package frontend

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"strings"
	"testing"
	"time"
)

func TestUpdatePublicKeyMatchesMygoJSON(t *testing.T) {
	b, err := os.ReadFile("../mygo.json")
	if err != nil {
		t.Skip(err)
	}
	if !strings.Contains(string(b), updatePublicKey) {
		t.Fatal("updatePublicKey differs from mygo.json")
	}
}

func TestMirrorSourceFallsBackOnTamperedFile(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	good := []byte("real archive")
	sum := sha256.Sum256(good)
	sig := base64.StdEncoding.EncodeToString(ed25519.Sign(priv, sum[:]))
	url := updateDownload + "v9.9.9/notes-9.9.9-to-x.delta"
	for _, tc := range []struct {
		name   string
		mirror []byte
		err    bool
		want   string
	}{{"ok", good, false, "mirror"}, {"tampered", []byte("evil archive"), false, "github"}, {"down", nil, true, "github"}} {
		var used string
		s := &mirrorSource{pub: pub, files: map[string]mirrorFile{url: {int64(len(good)), sig}}}
		s.get = func(_ context.Context, u string, _ time.Duration) (io.ReadCloser, error) {
			if strings.HasPrefix(u, updateMirror) {
				used = "mirror"
				if tc.err {
					return nil, errors.New("timeout")
				}
				return io.NopCloser(bytes.NewReader(tc.mirror)), nil
			}
			used = "github"
			return io.NopCloser(bytes.NewReader(good)), nil
		}
		r, err := s.Open(context.Background(), url)
		if err != nil {
			t.Fatal(tc.name, err)
		}
		b, _ := io.ReadAll(r)
		r.Close()
		if used != tc.want || !bytes.Equal(b, good) {
			t.Fatalf("%s: used %s, got %q", tc.name, used, b)
		}
	}
	if mirrored("https://evil.example/x") != "" {
		t.Fatal("foreign URL mirrored")
	}
}

func TestLocalizeReleaseNotes(t *testing.T) {
	bilingual := "Intro line\n\n### 中文\n- 新增功能\n```md\n### English\n```\n- 修复问题\n\n### English\n- Added feature\n- Fixed bug"
	if got := localizeReleaseNotes(bilingual, true); got != "Intro line\n\n- 新增功能\n```md\n### English\n```\n- 修复问题" {
		t.Fatalf("zh notes = %q", got)
	}
	if got := localizeReleaseNotes(bilingual, false); got != "Intro line\n\n- Added feature\n- Fixed bug" {
		t.Fatalf("en notes = %q", got)
	}

	enFirst := "### English\n- Hello\n\n### 简体中文\n- 你好"
	if got := localizeReleaseNotes(enFirst, true); got != "- 你好" {
		t.Fatalf("zh fallback order notes = %q", got)
	}
	if got := localizeReleaseNotes(enFirst, false); got != "- Hello" {
		t.Fatalf("en order notes = %q", got)
	}

	onlyZh := "### 中文\n- 仅中文说明"
	if got := localizeReleaseNotes(onlyZh, false); got != "- 仅中文说明" {
		t.Fatalf("single-language fallback = %q", got)
	}

	legacy := "- Legacy release note\n- Second item"
	if got := localizeReleaseNotes(legacy, true); got != legacy {
		t.Fatalf("legacy changed: %q", got)
	}
}

func TestLocalizeManifestNotesAndManifestModes(t *testing.T) {
	raw := `{
  "version": "0.1.14",
  "notes": "### 中文\n- 中文更新\n\n### English\n- English update",
  "date": "2026-11-30T00:00:00Z",
  "url": "https://github.com/mcxen/notes/releases/download/v0.1.14/notes-0.1.14-darwin-universal.tar.gz",
  "size": 1234,
  "signature": "sig==",
  "deltas": [{"from": "0.1.13", "url": "https://example.com/delta", "size": 100, "signature": "dsig=="}]
}`

	zhOut := localizeManifestNotes([]byte(raw), true)
	if !strings.Contains(string(zhOut), `"- 中文更新"`) && !strings.Contains(string(zhOut), "中文更新") {
		t.Fatalf("expected Chinese note in manifest: %s", zhOut)
	}
	if strings.Contains(string(zhOut), "English update") || !strings.Contains(string(zhOut), `"deltas"`) || !strings.Contains(string(zhOut), `"0.1.14"`) {
		t.Fatalf("unexpected manifest output: %s", zhOut)
	}

	// direct: true fetches releases/latest/download/update-<target>.json and localizes notes.
	var directURL string
	directSrc := &mirrorSource{
		target:  "darwin-universal",
		direct:  true,
		chinese: func() bool { return false },
		files:   map[string]mirrorFile{},
		get: func(_ context.Context, u string, _ time.Duration) (io.ReadCloser, error) {
			directURL = u
			return io.NopCloser(strings.NewReader(raw)), nil
		},
	}
	rc, err := directSrc.Manifest(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	gotDirect, _ := io.ReadAll(rc)
	rc.Close()
	if directURL != updateLatestDownload+"update-darwin-universal.json" {
		t.Fatalf("direct URL = %q", directURL)
	}
	if !strings.Contains(string(gotDirect), "- English update") || strings.Contains(string(gotDirect), "中文更新") {
		t.Fatalf("direct localized manifest = %s", gotDirect)
	}

	// direct: false uses mirror API -> manifest and localizes notes to Chinese.
	var mirrorURLs []string
	mirrorSrc := &mirrorSource{
		target:  "darwin-universal",
		direct:  false,
		chinese: func() bool { return true },
		files:   map[string]mirrorFile{},
		get: func(_ context.Context, u string, _ time.Duration) (io.ReadCloser, error) {
			mirrorURLs = append(mirrorURLs, u)
			if strings.Contains(u, "/releases/latest") && !strings.Contains(u, "update-") {
				return io.NopCloser(strings.NewReader(`{"tag_name":"v0.1.14"}`)), nil
			}
			return io.NopCloser(strings.NewReader(raw)), nil
		},
	}
	rc, err = mirrorSrc.Manifest(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	gotMirror, _ := io.ReadAll(rc)
	rc.Close()
	if len(mirrorURLs) != 2 || !strings.HasPrefix(mirrorURLs[0], updateMirror) || !strings.Contains(mirrorURLs[1], "v0.1.14/update-darwin-universal.json") {
		t.Fatalf("mirror URLs = %v", mirrorURLs)
	}
	if !strings.Contains(string(gotMirror), "中文更新") || strings.Contains(string(gotMirror), "English update") {
		t.Fatalf("mirror localized manifest = %s", gotMirror)
	}
}
