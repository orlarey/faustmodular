// origin.go : which web pages may connect (REMOTE-SPEC, S2).
//
// Listening on loopback keeps other machines out, not other web pages : a WebSocket is exempt from the same-origin policy, so any
// site open in the browser can dial ws://127.0.0.1. Such a page would take the seat of faustmodular, read the arguments of every
// call and forge the answers. The browser states the origin of the page in the Origin header, which a page cannot change : this
// is what is checked.
package main

import (
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// parseOrigin reduces "scheme://host[:port]" to lower case. It rejects
// anything else, "null" included : it is the origin of the sandboxed frames
// and of the file:// pages, which any site can produce.
func parseOrigin(s string) (*url.URL, error) {
	u, err := url.Parse(strings.ToLower(s))
	if err != nil {
		return nil, err
	}
	if (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
		u.User != nil || (u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.Fragment != "" {
		return nil, fmt.Errorf("%q is not an origin (expected scheme://host[:port])", s)
	}
	u.Path = ""
	return u, nil
}

// originAllowed tells whether a request comes from a page that may connect : that of the application, or one served by this machine
// (development).
func originAllowed(r *http.Request, app *url.URL) bool {
	values := r.Header.Values("Origin")
	if len(values) != 1 {
		return false
	}
	u, err := parseOrigin(values[0])
	if err != nil {
		return false
	}
	if ip := net.ParseIP(u.Hostname()); u.Hostname() == "localhost" || (ip != nil && ip.IsLoopback()) {
		return true
	}
	return u.Scheme == strings.ToLower(app.Scheme) && u.Host == strings.ToLower(app.Host)
}
