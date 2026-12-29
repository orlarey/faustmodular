// link.go : the way to the page, for this bridge and for the others.
//
// One page, one port, several assistants (REMOTE-SPEC, B4). The first bridge started listens on the port : it is the hub, the page
// connects to it (/page). The others find the port taken by a bridge of faustmodular and connect to it (/bridge) : the hub sends
// their calls to the page. When the hub stops, one of them takes the port, and the page connects again by itself.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// Application is the name the page and the bridge give each other.
const Application = "faustmodular"

// Message is everything that goes through a WebSocket.
type Message struct {
	Kind        string          `json:"kind"` // hello, ready, req, resp, ping, pong
	ID          string          `json:"id,omitempty"`
	Command     string          `json:"command,omitempty"`
	Arguments   json.RawMessage `json:"arguments,omitempty"`
	Result      json.RawMessage `json:"result,omitempty"`
	Error       json.RawMessage `json:"error,omitempty"`
	Application string          `json:"application,omitempty"`
	Version     string          `json:"version,omitempty"`
	Contract    string          `json:"contractVersion,omitempty"`
}

// The close codes the page knows (src/remote/Bridge.ts).
const (
	closeSuperseded = 4001 // another page connected
	closeRefused    = 4002 // not this application, or not this contract
)

const (
	maxMessage = 32 << 20
	writeWait  = 10 * time.Second
)

// Failure is an answer of the bridge itself : what the assistant should know when a call does not reach the page.
type Failure struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (f *Failure) Error() string { return f.Message }

// Link calls the page, directly or through the hub.
type Link struct {
	App      *url.URL
	Addr     string
	Contract string        // version
	Patience time.Duration // how long a call waits for a page, or for the hub to change
	Beat     time.Duration // between two pings
	Log      *slog.Logger

	mu      sync.Mutex
	peer    *peer         // the page (hub), or the hub
	trouble string        // why there is none, when it is not that no page is open
	changed chan struct{} // closed when one of them changes
	hub     bool
}

// Run keeps the link until ctx ends.
func (l *Link) Run(ctx context.Context) {
	for ctx.Err() == nil {
		listener, err := net.Listen("tcp", l.Addr)
		if err == nil {
			l.Log.Info("listening for the page", "addr", l.Addr)
			l.set(nil, "", true)
			l.serve(ctx, listener)
			return
		}
		if l.isBridge() {
			err = l.join(ctx)
			l.Log.Info("the first bridge left", "err", err)
		} else {
			l.set(nil, fmt.Sprintf("The port %s is used by another program than faustmodular-mcp (%v). Close it, or start the bridge with --port and give the same port in the Assistant panel of faustmodular.", l.Addr, err), false)
			l.Log.Error("port taken", "addr", l.Addr, "err", err)
		}
		select {
		case <-ctx.Done():
		case <-time.After(300 * time.Millisecond):
		}
	}
}

func (l *Link) set(p *peer, trouble string, hub bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.peer, l.trouble, l.hub = p, trouble, hub
	if l.changed != nil {
		close(l.changed)
	}
	l.changed = make(chan struct{})
}

func (l *Link) current() (*peer, string, <-chan struct{}) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.changed == nil {
		l.changed = make(chan struct{})
	}
	return l.peer, l.trouble, l.changed
}

// Call runs a command in the page. The error is a *Failure when the call did not reach it ; what the page refuses is in the message.
func (l *Link) Call(ctx context.Context, command string, arguments json.RawMessage) (*Message, error) {
	patience := time.NewTimer(l.Patience)
	defer patience.Stop()
	for {
		p, trouble, changed := l.current()
		if p != nil {
			return p.call(ctx, command, arguments)
		}
		select {
		case <-changed:
		case <-patience.C:
			if trouble == "" {
				trouble = "No page of faustmodular is connected. Ask the user to open " + l.App.String() + " and to click Connect in its Assistant panel (the plug, in the toolbar), then try again."
			}
			return nil, &Failure{"no_page", trouble}
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

/******************** THE HUB ********************/

type status struct {
	Application string `json:"application"`
	Bridge      bool   `json:"bridge"`
}

func (l *Link) serve(ctx context.Context, listener net.Listener) {
	mux := http.NewServeMux()
	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(status{Application, true})
	})
	mux.HandleFunc("/page", func(w http.ResponseWriter, r *http.Request) { l.page(ctx, w, r) })
	mux.HandleFunc("/bridge", func(w http.ResponseWriter, r *http.Request) { l.bridge(ctx, w, r) })
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	context.AfterFunc(ctx, func() { _ = server.Close() })
	_ = server.Serve(listener)
}

// page is the connection of faustmodular : one at a time, the last one that comes.
func (l *Link) page(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool {
		if originAllowed(r, l.App) {
			return true
		}
		l.Log.Warn("page refused: this site may not drive the assistant", "origin", r.Header.Values("Origin"))
		return false
	}}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := newPeer(conn)
	defer p.close()
	defer context.AfterFunc(ctx, p.close)() // the server does not close the WebSockets
	_ = p.write(Message{Kind: "hello", Application: Application, Version: Version, Contract: l.Contract})
	// the page says who it is before it takes the seat : faustcode, for one, has the same origin
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	var ready Message
	if err := conn.ReadJSON(&ready); err != nil || ready.Kind != "ready" {
		return
	}
	if ready.Application != Application || major(ready.Contract) != major(l.Contract) {
		reason := fmt.Sprintf("the bridge is for %s, contract %s", Application, l.Contract)
		l.Log.Warn("page refused", "application", ready.Application, "contract", ready.Contract, "reason", reason)
		p.closeWith(closeRefused, reason)
		return
	}
	previous, _, _ := l.current()
	l.set(p, "", true)
	if previous != nil {
		previous.closeWith(closeSuperseded, "another page connected")
	}
	l.Log.Info("page connected", "version", ready.Version)
	err = p.listen(l.Beat)
	l.mu.Lock()
	mine := l.peer == p
	l.mu.Unlock()
	if mine {
		l.set(nil, "", true)
	}
	l.Log.Info("page left", "err", err)
}

// bridge is the connection of another bridge : its calls go to the page. A web page has no business here.
func (l *Link) bridge(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return len(r.Header.Values("Origin")) == 0 }}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := newPeer(conn)
	defer p.close()
	defer context.AfterFunc(ctx, p.close)()
	ctx, cancel := context.WithCancel(ctx) // the calls of a bridge that leaves are given up
	defer cancel()
	p.serve = func(m Message) {
		answer, err := l.Call(ctx, m.Command, m.Arguments)
		if err != nil {
			failure, _ := json.Marshal(asFailure(err))
			answer = &Message{Error: failure}
		}
		_ = p.write(Message{Kind: "resp", ID: m.ID, Result: answer.Result, Error: answer.Error})
	}
	l.Log.Info("another bridge connected")
	_ = p.listen(l.Beat)
	l.Log.Info("another bridge left")
}

func asFailure(err error) *Failure {
	var f *Failure
	if errors.As(err, &f) {
		return f
	}
	return &Failure{"interrupted", err.Error()}
}

/******************** ANOTHER BRIDGE ********************/

// isBridge tells whether the program that has the port is a bridge of faustmodular.
func (l *Link) isBridge() bool {
	client := http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get("http://" + l.Addr + "/status")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	var s status
	return json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&s) == nil && s.Bridge && s.Application == Application
}

// join goes through the hub until it leaves.
func (l *Link) join(ctx context.Context) error {
	conn, _, err := websocket.DefaultDialer.DialContext(ctx, "ws://"+l.Addr+"/bridge", nil)
	if err != nil {
		return err
	}
	p := newPeer(conn)
	defer p.close()
	stop := context.AfterFunc(ctx, p.close)
	defer stop()
	l.Log.Info("the port is taken by another bridge: calls go through it", "addr", l.Addr)
	l.set(p, "", false)
	err = p.listen(l.Beat)
	l.set(nil, "", false)
	return err
}

/******************** A CONNECTION ********************/

type peer struct {
	conn    *websocket.Conn
	writing sync.Mutex
	serve   func(Message) // the requests received, each in its goroutine

	mu      sync.Mutex
	waiting map[string]chan Message
	closed  bool
}

func newPeer(conn *websocket.Conn) *peer {
	conn.SetReadLimit(maxMessage)
	return &peer{conn: conn, waiting: map[string]chan Message{}}
}

func (p *peer) write(m Message) error {
	p.writing.Lock()
	defer p.writing.Unlock()
	_ = p.conn.SetWriteDeadline(time.Now().Add(writeWait))
	return p.conn.WriteJSON(m)
}

func (p *peer) closeWith(code int, reason string) {
	_ = p.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(writeWait))
	// the other side reads the code before the connection is cut
	time.AfterFunc(500*time.Millisecond, p.close)
}

// close cuts the connection : the calls that wait are told.
func (p *peer) close() {
	_ = p.conn.Close()
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	for id, ch := range p.waiting {
		close(ch)
		delete(p.waiting, id)
	}
}

// listen reads until the connection ends. The other side answers the pings : silent for three of them, it is gone.
func (p *peer) listen(beat time.Duration) error {
	defer p.close()
	done := make(chan struct{})
	defer close(done)
	go func() {
		ticker := time.NewTicker(beat)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if p.write(Message{Kind: "ping"}) != nil {
					p.close()
					return
				}
			}
		}
	}()
	for {
		_ = p.conn.SetReadDeadline(time.Now().Add(3 * beat))
		var m Message
		if err := p.conn.ReadJSON(&m); err != nil {
			return err
		}
		switch m.Kind {
		case "ping":
			_ = p.write(Message{Kind: "pong"})
		case "req":
			if p.serve != nil {
				go p.serve(m)
			}
		case "resp":
			p.mu.Lock()
			ch := p.waiting[m.ID]
			delete(p.waiting, m.ID)
			p.mu.Unlock()
			if ch != nil {
				ch <- m // room for one
			}
		}
	}
}

func (p *peer) call(ctx context.Context, command string, arguments json.RawMessage) (*Message, error) {
	id, ch := uuid.NewString(), make(chan Message, 1)
	gone := &Failure{"page_left", "The page of faustmodular disconnected during the call: it may have been done or not. Read the scene again before going on."}
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return nil, gone
	}
	p.waiting[id] = ch
	p.mu.Unlock()
	defer func() { p.mu.Lock(); delete(p.waiting, id); p.mu.Unlock() }()
	if err := p.write(Message{Kind: "req", ID: id, Command: command, Arguments: arguments}); err != nil {
		return nil, gone
	}
	select {
	case m, ok := <-ch:
		if !ok {
			return nil, gone
		}
		return &m, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
