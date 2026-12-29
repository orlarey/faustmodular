// server.go : the MCP server, one tool per command of the contract.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func newServer(contract *Contract, link *Link, timeout time.Duration) *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "faustmodular-mcp", Title: "faustmodular", Version: Version}, &mcp.ServerOptions{Instructions: contract.Instructions})
	for _, t := range contract.Tools {
		tool := &mcp.Tool{Name: t.Name, Description: t.Description, InputSchema: t.InputSchema}
		if len(t.OutputSchema) > 0 {
			tool.OutputSchema = t.OutputSchema
		}
		if t.Annotations != nil {
			tool.Annotations = &mcp.ToolAnnotations{ReadOnlyHint: t.Annotations.ReadOnly, DestructiveHint: t.Annotations.Destructive}
		}
		server.AddTool(tool, func(ctx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			arguments := req.Params.Arguments
			if len(arguments) == 0 {
				arguments = json.RawMessage("{}")
			}
			ctx, cancel := context.WithTimeout(ctx, timeout)
			defer cancel()
			answer, err := link.Call(ctx, t.Name, arguments)
			switch {
			case errors.Is(err, context.DeadlineExceeded):
				return refused(marshal(Failure{"timeout", "No answer of faustmodular within " + timeout.String() + ": the command may still end. Read the scene again before going on."})), nil
			case err != nil:
				return refused(marshal(asFailure(err))), nil
			case len(answer.Error) > 0:
				return refused(answer.Error), nil
			}
			return result(answer.Result, false), nil
		})
	}
	return server
}

func marshal(v any) json.RawMessage {
	raw, _ := json.Marshal(v)
	return raw
}

func refused(raw json.RawMessage) *mcp.CallToolResult { return result(raw, true) }

// result gives the answer as data, and as text to the clients that show only text.
func result(raw json.RawMessage, isError bool) *mcp.CallToolResult {
	r := &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(raw)}}, IsError: isError}
	if !isError {
		r.StructuredContent = raw
	}
	return r
}
