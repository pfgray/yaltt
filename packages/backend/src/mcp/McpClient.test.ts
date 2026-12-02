import { strict as assert } from "assert";
import { test } from "node:test";
import { decodeJwtPayload, parseMcpBody } from "./McpClient";

test("parses a plain JSON body", () => {
  assert.deepEqual(parseMcpBody("application/json", '{"id":1,"result":{}}'), {
    id: 1,
    result: {},
  });
});

test("takes the JSON from the first data event of a stream", () => {
  const stream =
    'event: message\ndata: {"id":1,\ndata: "result":{"ok":true}}\n\n' +
    'event: message\ndata: {"id":2}\n\n';
  assert.deepEqual(parseMcpBody("text/event-stream; charset=utf-8", stream), {
    id: 1,
    result: { ok: true },
  });
});

test("skips events without data", () => {
  assert.deepEqual(
    parseMcpBody("text/event-stream", ': ping\n\ndata: {"id":3}\n\n'),
    { id: 3 }
  );
});

test("returns undefined for empty or unparseable bodies", () => {
  assert.equal(parseMcpBody("application/json", ""), undefined);
  assert.equal(parseMcpBody("application/json", "not json"), undefined);
  assert.equal(parseMcpBody("text/event-stream", "data: nope\n\n"), undefined);
});

test("decodes a JWT payload and rejects other strings", () => {
  const payload = Buffer.from(JSON.stringify({ aud: "x", sub: "1" })).toString(
    "base64url"
  );
  assert.deepEqual(decodeJwtPayload(`e30.${payload}.sig`), {
    aud: "x",
    sub: "1",
  });
  assert.equal(decodeJwtPayload("opaque-token"), undefined);
  assert.equal(decodeJwtPayload("a.!!!.c"), undefined);
});
