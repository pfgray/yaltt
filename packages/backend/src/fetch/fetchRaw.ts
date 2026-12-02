import { Effect, pipe } from "effect";
import * as fetch from "node-fetch";
import { FetchError, FetchService } from "./FetchService";

export type RawResponse = {
  status: number;
  headers: fetch.Headers;
  text: string;
};

/**
 * Sends a request and returns the status, headers and body text without
 * judging the status or parsing the body. Unlike `Fetch.req` it doesn't log
 * the request body, which matters for requests that carry tokens and codes.
 */
export const fetchRaw = (
  url: string,
  init: fetch.RequestInit
): Effect.Effect<RawResponse, FetchError, FetchService> =>
  pipe(
    FetchService,
    Effect.flatMap((fs) => fs.fetch(url, init)),
    Effect.flatMap((resp) =>
      pipe(
        Effect.tryPromise(() => resp.text()),
        Effect.map((text) => ({
          status: resp.status,
          headers: resp.headers,
          text,
        })),
        Effect.mapError(
          (reason): FetchError => ({ _tag: "fetch_error", url, reason })
        )
      )
    )
  );
