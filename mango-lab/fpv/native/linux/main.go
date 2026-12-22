// Mango Studio portable launcher. No files are served from the current directory.
package main

import (
	_ "embed"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os/exec"
	"runtime"
	"time"
)

//go:embed Mango-Studio.html
var studio []byte

//go:embed Mango-Devices-LICENSES.txt
var notices []byte

func main() {
	open := flag.Bool("open", true, "open the system browser")
	port := flag.Int("port", 8792, "loopback TCP port")
	flag.Parse()
	listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	address := listener.Addr().String()
	endpoint := "http://" + address + "/"
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != address || (r.Method != "GET" && r.Method != "HEAD") {
				http.Error(w, "Forbidden", 403)
				return
			}
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "no-store")
			switch r.URL.Path {
			case "/", "/index.html":
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				w.Write(studio)
			case "/licenses":
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				w.Write(notices)
			default:
				http.NotFound(w, r)
			}
		})}
	fmt.Println("Mango Studio", endpoint)
	if *open {
		go func() {
			opener := "xdg-open"
			if runtime.GOOS == "darwin" {
				opener = "/usr/bin/open"
			}
			if err := exec.Command(opener, endpoint).Run(); err != nil {
				log.Print("Open in a browser: ", endpoint)
			}
		}()
	}
	log.Fatal(server.Serve(listener))
}
