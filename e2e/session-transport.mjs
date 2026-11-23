import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Next 16.4.6 strips the handler's Content-Encoding, then compresses again.
// Fetch decodes one layer: pre-gzipped session bodies still fail response.json().
export async function checkSessionTransport({ base, sessionId, project }) {
  const encodings = ["gzip", "gzip;q=0, br", "gzip;q=invalid, *;q=1", "identity"];
  for (const encoding of encodings) {
    for (const path of ["/api/sessions", `/api/sessions/${sessionId}`]) {
      const response = await fetch(`${base}${path}`, {
        headers: { "Accept-Encoding": encoding },
        signal: AbortSignal.timeout(30_000),
      });
      assert.equal(response.status, 200, `${path}: ${encoding}`);
      const body = await response.json();
      assert.ok(Buffer.byteLength(JSON.stringify(body)) > 1024, "Fixture must exercise large responses");
      assert.match(response.headers.get("Vary") ?? "", /(?:^|,\s*)Accept-Encoding(?:\s*,|$)/i);
      if (encoding.includes("q=")) {
        assert.notEqual(response.headers.get("Content-Encoding"), "gzip", encoding);
      } else {
        assert.equal(response.headers.get("Content-Encoding"), encoding === "gzip" ? "gzip" : null, encoding);
      }
      if (path === "/api/sessions") {
        assert.ok(body.sessions.some((session) => session.id === sessionId));
        assert.equal(response.headers.get("Cache-Control"), "no-store");
      } else {
        assert.equal(body.sessionId, sessionId);
        assert.ok(body.context.messages.length > 0);
      }
    }
  }
  console.log("PASS: session list/detail JSON decodes with gzip, disabled/invalid gzip, and identity");
  await checkFileWatchDelivery(base, project);
}

async function readEvent(reader, name) {
  const decoder = new TextDecoder();
  let frame = "";
  while (!frame.includes("\n\n")) {
    const { done, value } = await reader.read();
    assert.equal(done, false, `SSE ended before ${name}`);
    frame += decoder.decode(value, { stream: true });
  }
  assert.ok(frame.startsWith(`event: ${name}\n`), frame);
  return JSON.parse(frame.split("\n").find((line) => line.startsWith("data: ")).slice(6));
}

async function checkFileWatchDelivery(base, project) {
  const directory = mkdtempSync(join(project, "transport-watch-"));
  const file = join(directory, "watched.txt");
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), 10_000);
  try {
    writeFileSync(file, "before");
    const path = file.split(/[\\/]/).filter(Boolean).map(encodeURIComponent).join("/");
    const response = await fetch(`${base}/api/files/${path}?type=watch`, {
      headers: { "Accept-Encoding": "gzip" },
      signal: abort.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type"), /text\/event-stream/);
    assert.match(response.headers.get("Cache-Control"), /no-transform/);
    assert.equal(response.headers.get("Content-Encoding"), null);
    const reader = response.body.getReader();
    await readEvent(reader, "connected");
    appendFileSync(file, "after");
    assert.equal((await readEvent(reader, "change")).size, 11);
    console.log("PASS: file-watch SSE delivers connected/change events without compression or buffering");
  } finally {
    clearTimeout(deadline);
    abort.abort();
    rmSync(directory, { recursive: true, force: true });
  }
}
