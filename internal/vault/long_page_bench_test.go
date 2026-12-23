package vault

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// The actual desktop storage path on a temporary filesystem. No remote folder or user data.
func BenchmarkLongPageSave(b *testing.B) {
	for _, n := range []int{100, 1000, 5000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			dir := b.TempDir()
			v, err := Open(dir)
			if err != nil {
				b.Fatal(err)
			}
			defer v.Close()
			v.flushWait = time.Hour
			put := func(w Write) {
				if _, e := v.Write(w); e != nil {
					b.Fatal(e)
				}
			}
			put(Write{Action: "put", Collection: Pages, ID: "doc", Value: Record{"title": "合成长页"}})
			for i := 0; i < n; i++ {
				rec := Record{"page": "doc", "order": i * 1024, "kind": "text", "content": []any{Record{"text": "缓存 Markdown ", "marks": Record{"bold": true}}, Record{"text": fmt.Sprint(i)}}}
				switch i % 20 {
				case 1:
					rec["kind"] = "code"
				case 2:
					rec["kind"] = "table"
					rec["table"] = Record{"columns": []any{Record{"id": "c"}}, "rows": Record{"r": Record{"order": 1, "cells": Record{"c": []any{Record{"text": "单元格"}}}}}}
				case 3:
					rec["content"] = []any{Record{"embed": Record{"mention": Record{"kind": "image", "file": Record{"name": "local.png", "path": "files/local.png", "owner": "bench", "type": "image/png"}}}}}
				}
				put(Write{Action: "put", Collection: Blocks, ID: BlockRecordID("doc", fmt.Sprint("b", i)), Value: rec})
			}
			if e := v.Flush(); e != nil {
				b.Fatal(e)
			}
			info, err := os.Stat(filepath.Join(dir, "pages", "doc.json"))
			if err != nil {
				b.Fatal(err)
			}
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				put(Write{Action: "patch", Collection: Blocks, ID: BlockRecordID("doc", "b0"), Patch: Record{"content": []any{Record{"text": fmt.Sprint("edit ", i)}}}})
				if e := v.Flush(); e != nil {
					b.Fatal(e)
				}
			}
			b.StopTimer()
			b.ReportMetric(float64(info.Size()), "page-bytes")
			// Count and compare every record outside the timing window, including
			// rich runs, tables and image references, not just the edited block.
			before, err := json.Marshal(v.Snapshot().Records)
			if err != nil {
				b.Fatal(err)
			}
			if err := v.Close(); err != nil {
				b.Fatal(err)
			}
			reopened, err := Open(dir)
			if err != nil {
				b.Fatal(err)
			}
			defer reopened.Close()
			rows := reopened.Snapshot().Records
			after, err := json.Marshal(rows)
			if err != nil || len(rows) != n+1 || !bytes.Equal(before, after) {
				b.Fatalf("record contents, ordering or count changed on reopen: %v", err)
			}
		})
	}
}
