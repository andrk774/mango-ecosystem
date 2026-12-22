package main

import (
	_ "embed"
	"net/url"
	"os"
	"path/filepath"

	webview "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// The build stages these resources alongside this source in a temporary directory.
//
//go:embed Mango-Studio.html
var game []byte

//go:embed Mango-Devices-LICENSES.txt
var notices []byte

func alert(message string) {
	body, _ := windows.UTF16PtrFromString(message)
	caption, _ := windows.UTF16PtrFromString("Mango Studio")
	windows.MessageBox(0, body, caption, windows.MB_ICONERROR)
}

// WebView2 NavigateToString is limited to 2 MB. A stable file URL also keeps
// the simulator's localStorage across launches. Replace the file atomically.
func install(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), "mango-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, writeErr := tmp.Write(data)
	closeErr := tmp.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), path)
}

func main() {
	// Use the embedded WebView2 loader and system DLLs only.
	if err := windows.SetDefaultDllDirectories(windows.LOAD_LIBRARY_SEARCH_SYSTEM32); err != nil {
		alert("Нужна Windows 10 или новее.")
		return
	}
	if version, err := webviewloader.GetInstalledVersion(); version == "" || err != nil {
		alert("Установите Microsoft Edge WebView2 Runtime x64 и запустите студию снова.")
		return
	}
	base, err := os.UserCacheDir()
	dir := filepath.Join(base, "MangoFPV")
	gamePath := filepath.Join(dir, "Mango-Studio.html")
	if err != nil || os.MkdirAll(dir, 0700) != nil ||
		install(filepath.Join(dir, "LICENSES.txt"), notices) != nil ||
		install(gamePath, game) != nil {
		alert("Не удалось сохранить файлы студии. Проверьте свободное место и доступ к LocalAppData.")
		return
	}
	screen := windows.NewLazySystemDLL("user32.dll").NewProc("GetSystemMetrics")
	width, _, _ := screen.Call(0)
	height, _, _ := screen.Call(1)
	w := webview.NewWithOptions(webview.WebViewOptions{
		AutoFocus: true,
		DataPath:  filepath.Join(dir, "WebView2"),
		WindowOptions: webview.WindowOptions{
			Title: "Mango Studio", Center: true, IconId: 2,
			Width:  min(1440, uint(width)*9/10),
			Height: min(900, uint(height)*9/10),
		},
	})
	if w == nil {
		alert("Не удалось создать окно студии. Проверьте Microsoft Edge WebView2 Runtime.")
		return
	}
	defer w.Destroy()
	w.Init("addEventListener('drop',e=>e.preventDefault());addEventListener('dragover',e=>e.preventDefault())")
	page := url.URL{Scheme: "file", Path: "/" + filepath.ToSlash(gamePath)}
	w.Navigate(page.String())
	w.Run()
}
