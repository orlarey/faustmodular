package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

const appOrigin = "https://orlarey.github.io"

func readContract(t *testing.T) (*Contract, []byte) {
	t.Helper()
	data, err := os.ReadFile("../public/mcp/tools.json")
	if err != nil {
		t.Fatal(err)
	}
	c, err := parseContract(data)
	if err != nil {
		t.Fatal(err)
	}
	return c, data
}

func freeAddr(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().String()
}

type running struct {
	*Link
	stop func()
}

func start(t *testing.T, addr string) running {
	t.Helper()
	app, _ := url.Parse(appOrigin + "/faustmodular/")
	l := &Link{App: app, Addr: addr, Contract: "1.0.0", Patience: 1500 * time.Millisecond, Beat: 100 * time.Millisecond, Log: quiet}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { l.Run(ctx); close(done) }()
	stop := sync.OnceFunc(func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Error("the link does not stop")
		}
	})
	t.Cleanup(stop)
	return running{l, stop}
}

func dial(addr, path string, origins ...string) (*websocket.Conn, int, error) {
	h := http.Header{}
	for _, o := range origins {
		h.Add("Origin", o)
	}
	c, resp, err := websocket.DefaultDialer.Dial("ws://"+addr+path, h)
	code := 0
	if resp != nil {
		code = resp.StatusCode
	}
	return c, code, err
}

// a page that answers each command by its name and its arguments ; "slow" after a while, "never" not at all.
type page struct {
	conn  *websocket.Conn
	ended chan error
}

func openPage(t *testing.T, addr, name, application, contract string) *page {
	t.Helper()
	var conn *websocket.Conn
	var err error
	for i := 0; i < 50; i++ {
		if conn, _, err = dial(addr, "/page", appOrigin); err == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil {
		t.Fatal(err)
	}
	p := &page{conn, make(chan error, 1)}
	t.Cleanup(func() { conn.Close() })
	var hello Message
	if err := conn.ReadJSON(&hello); err != nil || hello.Kind != "hello" || hello.Application != Application {
		t.Fatalf("hello: %+v %v", hello, err)
	}
	var writing sync.Mutex
	write := func(m Message) { writing.Lock(); defer writing.Unlock(); _ = conn.WriteJSON(m) }
	write(Message{Kind: "ready", Application: application, Contract: contract, Version: name})
	go func() {
		for {
			var m Message
			if err := conn.ReadJSON(&m); err != nil {
				p.ended <- err
				return
			}
			switch m.Kind {
			case "ping":
				write(Message{Kind: "pong"})
			case "req":
				go func() {
					switch m.Command {
					case "never":
						return
					case "slow":
						time.Sleep(200 * time.Millisecond)
					case "wrong":
						write(Message{Kind: "resp", ID: m.ID, Error: json.RawMessage(`{"code":"unknown_module"}`)})
						return
					}
					raw, _ := json.Marshal(map[string]any{"page": name, "command": m.Command, "arguments": m.Arguments})
					write(Message{Kind: "resp", ID: m.ID, Result: raw})
				}()
			}
		}
	}()
	return p
}

func call(l *Link, command string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	m, err := l.Call(ctx, command, json.RawMessage(`{"x":1}`))
	if err != nil {
		return asFailure(err).Code
	}
	if len(m.Error) > 0 {
		return string(m.Error)
	}
	var r struct{ Page, Command string }
	_ = json.Unmarshal(m.Result, &r)
	return r.Page + ":" + r.Command
}

func eventually(t *testing.T, what string, want string, f func() string) {
	t.Helper()
	got := ""
	for end := time.Now().Add(6 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if got = f(); got == want {
			return
		}
	}
	t.Fatalf("%s: want %q, got %q", what, want, got)
}

func TestCallsReachThePage(t *testing.T) {
	l := start(t, freeAddr(t))
	if got := call(l.Link, "get_scene"); got != "no_page" {
		t.Fatalf("without a page: %q", got)
	}
	openPage(t, l.Addr, "A", Application, "1.4.2")
	eventually(t, "a page", "A:get_scene", func() string { return call(l.Link, "get_scene") })
	if got := call(l.Link, "wrong"); got != `{"code":"unknown_module"}` {
		t.Errorf("an error of the page: %q", got)
	}
	// many at once, each its answer
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Go(func() {
			name := []string{"slow", "fast"}[i%2] // the fast ones overtake the slow ones
			if got := call(l.Link, name); got != "A:"+name {
				t.Errorf("%s: %q", name, got)
			}
		})
	}
	wg.Wait()
	// longer than three beats without a call : the pings keep the connection
	time.Sleep(500 * time.Millisecond)
	if got := call(l.Link, "again"); got != "A:again" {
		t.Errorf("after a silence: %q", got)
	}
}

func TestTheLastPageTakesTheSeat(t *testing.T) {
	l := start(t, freeAddr(t))
	a := openPage(t, l.Addr, "A", Application, "1.0.0")
	eventually(t, "A", "A:x", func() string { return call(l.Link, "x") })
	b := openPage(t, l.Addr, "B", Application, "1.0.0")
	eventually(t, "B", "B:x", func() string { return call(l.Link, "x") })
	select {
	case err := <-a.ended:
		if !websocket.IsCloseError(err, closeSuperseded) {
			t.Errorf("A is told %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Error("A is not told")
	}
	time.Sleep(700 * time.Millisecond) // A is cut : B keeps the seat
	if got := call(l.Link, "x"); got != "B:x" {
		t.Errorf("after A is cut: %q", got)
	}
	b.conn.Close()
	eventually(t, "nobody", "no_page", func() string { return call(l.Link, "x") })
}

func TestACallIsToldThatThePageLeft(t *testing.T) {
	l := start(t, freeAddr(t))
	p := openPage(t, l.Addr, "A", Application, "1.0.0")
	eventually(t, "A", "A:x", func() string { return call(l.Link, "x") })
	time.AfterFunc(200*time.Millisecond, func() { p.conn.Close() })
	begin := time.Now()
	if got := call(l.Link, "never"); got != "page_left" || time.Since(begin) > 2*time.Second {
		t.Errorf("%q after %v", got, time.Since(begin))
	}
}

func TestOtherApplicationsAndContractsAreRefused(t *testing.T) {
	l := start(t, freeAddr(t))
	good := openPage(t, l.Addr, "A", Application, "1.0.0")
	eventually(t, "A", "A:x", func() string { return call(l.Link, "x") })
	for _, c := range [][2]string{{"faustcode", "1.0.0"}, {Application, "2.0.0"}, {Application, ""}} {
		p := openPage(t, l.Addr, "bad", c[0], c[1])
		if err := <-p.ended; !websocket.IsCloseError(err, closeRefused) {
			t.Errorf("%v: %v", c, err)
		}
	}
	if got := call(l.Link, "x"); got != "A:x" {
		t.Errorf("the page lost its seat: %q", got)
	}
	_ = good
}

func TestOrigins(t *testing.T) {
	l := start(t, freeAddr(t))
	eventually(t, "listening", "true", func() string { return fmt.Sprint(l.isBridge()) })
	accepted := [][]string{{appOrigin}, {"HTTPS://Orlarey.GitHub.io"}, {"http://localhost:5173"}, {"http://127.0.0.1:8080"}, {"http://[::1]:80"}}
	refused := [][]string{nil, {""}, {"null"}, {"https://evil.example"}, {"http://orlarey.github.io"}, {"https://orlarey.github.io:444"},
		{"https://orlarey.github.io.evil.example"}, {"https://evil.orlarey.github.io"}, {"https://orlarey.github.io@evil.example"},
		{"http://localhost.evil.example"}, {"http://127.0.0.1.evil.example"}, {"file://"}, {appOrigin, "https://evil.example"}}
	for _, o := range accepted {
		if c, code, err := dial(l.Addr, "/page", o...); err != nil {
			t.Errorf("page %q: refused, %d", o, code)
		} else {
			c.Close()
		}
	}
	for _, o := range refused {
		if _, code, err := dial(l.Addr, "/page", o...); err == nil || code != http.StatusForbidden {
			t.Errorf("page %q: want 403, got %d", o, code)
		}
	}
	// no page may pass for a bridge, not even that of faustmodular
	for _, o := range append(accepted, refused[1:]...) {
		if _, code, err := dial(l.Addr, "/bridge", o...); err == nil || code != http.StatusForbidden {
			t.Errorf("bridge %q: want 403, got %d", o, code)
		}
	}
}

func TestSeveralBridges(t *testing.T) {
	addr := freeAddr(t)
	first := start(t, addr)
	openPage(t, addr, "A", Application, "1.0.0")
	eventually(t, "first", "A:x", func() string { return call(first.Link, "x") })
	second, third := start(t, addr), start(t, addr)
	for _, l := range []running{second, third} {
		eventually(t, "through the first", "A:y", func() string { return call(l.Link, "y") })
		if got := call(l.Link, "wrong"); got != `{"code":"unknown_module"}` {
			t.Errorf("an error through the first: %q", got)
		}
	}
	// the first one leaves : another takes the port, the page comes back
	first.stop()
	openPage(t, addr, "B", Application, "1.0.0")
	for _, l := range []running{second, third} {
		eventually(t, "after the first", "B:z", func() string { return call(l.Link, "z") })
	}
	hubs := 0
	for _, l := range []running{second, third} {
		l.mu.Lock()
		if l.hub {
			hubs++
		}
		l.mu.Unlock()
	}
	if hubs != 1 {
		t.Errorf("%d hubs", hubs)
	}
}

func TestAPortTakenByAnotherProgram(t *testing.T) {
	other := httptest.NewServer(http.NotFoundHandler())
	addr := strings.TrimPrefix(other.URL, "http://")
	l := start(t, addr)
	time.Sleep(200 * time.Millisecond)
	_, err := l.Call(context.Background(), "x", nil)
	if err == nil || !strings.Contains(err.Error(), "used by another program") {
		t.Fatalf("got %v", err)
	}
	other.Close()
	openPage(t, addr, "A", Application, "1.0.0")
	eventually(t, "once free", "A:x", func() string { return call(l.Link, "x") })
}

func TestTheContractIsReadThenKept(t *testing.T) {
	_, data := readContract(t)
	kept := filepath.Join(t.TempDir(), "sub", "contract.json")
	served, status := data, http.StatusOK
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/faustmodular/mcp/tools.json" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write(served)
	}))
	defer site.Close()
	app, _ := url.Parse(site.URL + "/faustmodular/")
	load := func() string {
		c, err := loadContract(app, kept, quiet)
		if err != nil {
			return "error"
		}
		return fmt.Sprint(len(c.Tools))
	}
	if got := load(); got != "10" {
		t.Fatalf("read: %s", got)
	}
	for _, bad := range []string{"<html>", `{"application":"faustcode","contractVersion":"1.0.0","tools":[{"name":"a","inputSchema":{"type":"object"}}]}`, `{"application":"faustmodular","contractVersion":"1","tools":[]}`} {
		served = []byte(bad)
		if got := load(); got != "10" {
			t.Errorf("%s: %s", bad, got)
		}
	}
	served, status = data, http.StatusInternalServerError
	if got := load(); got != "10" {
		t.Errorf("site in trouble: %s", got)
	}
	site.Close()
	if got := load(); got != "10" {
		t.Errorf("without network: %s", got)
	}
	os.Remove(kept)
	if got := load(); got != "error" {
		t.Errorf("without a copy: %s", got)
	}
}

func TestTheToolsOfTheClient(t *testing.T) {
	contract, _ := readContract(t)
	l := start(t, freeAddr(t))
	server := newServer(contract, l.Link, time.Second)
	here, there := mcp.NewInMemoryTransports()
	ctx := context.Background()
	if _, err := server.Connect(ctx, here, nil); err != nil {
		t.Fatal(err)
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil).Connect(ctx, there, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	if got := client.InitializeResult().Instructions; got != contract.Instructions || got == "" {
		t.Errorf("instructions: %q", got)
	}
	list, err := client.ListTools(ctx, nil)
	if err != nil || len(list.Tools) != len(contract.Tools) {
		t.Fatalf("%v, %v", list, err)
	}
	for _, tool := range list.Tools {
		if readOnly := tool.Name != "edit_scene" && tool.Name != "undo_edit" && tool.Name != "press"; tool.Annotations.ReadOnlyHint != readOnly {
			t.Errorf("%s: read only %v", tool.Name, tool.Annotations.ReadOnlyHint)
		}
	}
	text := func(name string, arguments any) (string, bool) {
		r, err := client.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: arguments})
		if err != nil {
			t.Fatal(err)
		}
		return r.Content[0].(*mcp.TextContent).Text, r.IsError
	}
	if got, isError := text("get_scene", nil); !isError || !strings.Contains(got, "timeout") && !strings.Contains(got, "Assistant panel") {
		t.Errorf("without a page: %s", got)
	}
	openPage(t, l.Addr, "A", Application, "1.0.0")
	eventually(t, "page", "A:x", func() string { return call(l.Link, "x") })
	if got, isError := text("get_module", map[string]any{"module": "3"}); isError || got != `{"arguments":{"module":"3"},"command":"get_module","page":"A"}` {
		t.Errorf("get_module: %s", got)
	}
}
