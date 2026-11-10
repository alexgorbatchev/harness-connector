import { Effect, PubSub, Stream } from "effect";
import type { Scope } from "effect";

import type { AgentEvent } from "../types";

export type EventHub = {
  readonly publish: (event: AgentEvent) => Effect.Effect<void>;
  readonly subscribe: Effect.Effect<Stream.Stream<AgentEvent>, never, Scope.Scope>;
};

export const makeEventHub: Effect.Effect<EventHub> = Effect.map(PubSub.unbounded<AgentEvent>(), (pubsub) => ({
  publish: (event) => Effect.asVoid(PubSub.publish(pubsub, event)),
  subscribe: Effect.map(PubSub.subscribe(pubsub), Stream.fromSubscription),
}));
