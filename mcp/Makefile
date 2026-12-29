# The bridge between an MCP client and the page of faustmodular (../Documentation/REMOTE-SPEC.md).
.PHONY: build test clean

build:
	go build -trimpath -ldflags='-s -w' -o faustmodular-mcp .

test:
	go vet ./... && go test -race ./...

clean:
	rm -f faustmodular-mcp faustmodular-mcp.exe
