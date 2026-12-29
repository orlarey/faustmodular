// contract.go : what the page of faustmodular can do, read where it is published.
//
// The bridge knows no command (REMOTE-SPEC, B2) : <app>/mcp/tools.json lists them, with their arguments. A copy is kept, to start
// without network ; a new command of faustmodular needs no new bridge.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Tool is one command, its schemas kept as they are written.
type Tool struct {
	Name         string           `json:"name"`
	Description  string           `json:"description"`
	InputSchema  json.RawMessage  `json:"inputSchema"`
	OutputSchema json.RawMessage  `json:"outputSchema"`
	Annotations  *ToolAnnotations `json:"annotations,omitempty"`
}

type ToolAnnotations struct {
	ReadOnly    bool  `json:"readOnlyHint"`
	Destructive *bool `json:"destructiveHint"`
}

type Contract struct {
	Application  string `json:"application"`
	Version      string `json:"contractVersion"`
	Instructions string `json:"instructions"`
	Tools        []Tool `json:"tools"`
}

const maxContract = 4 << 20

func parseContract(data []byte) (*Contract, error) {
	var c Contract
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, err
	}
	if c.Application != Application {
		return nil, fmt.Errorf("the application is %q, not %q", c.Application, Application)
	}
	if major(c.Version) == "" || len(c.Tools) == 0 {
		return nil, fmt.Errorf("no version, or no tool")
	}
	seen := map[string]bool{}
	for _, t := range c.Tools {
		if t.Name == "" || seen[t.Name] {
			return nil, fmt.Errorf("a tool has no name, or %q is there twice", t.Name)
		}
		seen[t.Name] = true
		var schema struct {
			Type string `json:"type"`
		}
		if json.Unmarshal(t.InputSchema, &schema) != nil || schema.Type != "object" {
			return nil, fmt.Errorf("the arguments of %q are not an object", t.Name)
		}
	}
	return &c, nil
}

// major is the first number of "1.2.3", "" if it is not a version.
func major(version string) string {
	parts := strings.Split(version, ".")
	if len(parts) != 3 {
		return ""
	}
	for _, p := range parts {
		if p == "" || strings.Trim(p, "0123456789") != "" {
			return ""
		}
	}
	return parts[0]
}

// keptPath is where the contract of an application is kept.
func keptPath(app *url.URL) string {
	dir, err := os.UserCacheDir()
	if err != nil {
		return ""
	}
	name := strings.Trim(strings.Map(func(r rune) rune {
		if strings.ContainsRune("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-", r) {
			return r
		}
		return '_'
	}, app.Host+app.Path), "_")
	return filepath.Join(dir, "faustmodular-mcp", name+".json")
}

// loadContract reads the contract of the application, or the copy kept by a previous start.
func loadContract(app *url.URL, kept string, log *slog.Logger) (*Contract, error) {
	address := app.JoinPath("mcp", "tools.json").String()
	data, err := fetch(address)
	var c *Contract
	if err == nil {
		c, err = parseContract(data)
	}
	if err == nil {
		if kept != "" {
			if e := keep(kept, data); e != nil {
				log.Warn("the contract could not be kept", "err", e)
			}
		}
		return c, nil
	}
	if kept != "" {
		if data, e := os.ReadFile(kept); e == nil {
			if c, e := parseContract(data); e == nil {
				log.Warn("contract not read, the copy kept is used", "address", address, "err", err)
				return c, nil
			}
		}
	}
	return nil, fmt.Errorf("the commands of faustmodular could not be read at %s: %w", address, err)
}

func fetch(address string) ([]byte, error) {
	client := http.Client{Timeout: 10 * time.Second}
	resp, err := client.Get(address)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("answer %s", resp.Status)
	}
	return io.ReadAll(io.LimitReader(resp.Body, maxContract))
}

// keep writes the whole file, or nothing (several bridges may start together).
func keep(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), "contract-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err == nil {
		err = f.Close()
	} else {
		f.Close()
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
