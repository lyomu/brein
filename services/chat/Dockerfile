# Company Brain realtime gateway (Phoenix). Holds sockets only; all data stays in the API.
FROM hexpm/elixir:1.17.3-erlang-27.1.2-alpine-3.20.3 AS build
ENV MIX_ENV=prod
WORKDIR /app
RUN mix local.hex --force && mix local.rebar --force
COPY mix.exs mix.lock* ./
RUN mix deps.get --only prod && mix deps.compile
COPY config config
COPY lib lib
RUN mix compile --warnings-as-errors && mix release

# Runs the tests: docker build --target test services/chat
FROM hexpm/elixir:1.17.3-erlang-27.1.2-alpine-3.20.3 AS test
ENV MIX_ENV=test
WORKDIR /app
RUN mix local.hex --force && mix local.rebar --force
COPY mix.exs mix.lock* ./
RUN mix deps.get && mix deps.compile
COPY config config
COPY lib lib
COPY test test
RUN mix test

FROM alpine:3.20.3
RUN apk add --no-cache libstdc++ libgcc openssl ncurses-libs && adduser -D -u 10001 chat
WORKDIR /app
COPY --from=build --chown=chat:chat /app/_build/prod/rel/chat ./
USER chat
ENV PORT=4000 RELEASE_TMP=/tmp
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4000/healthz || exit 1
CMD ["bin/chat", "start"]
