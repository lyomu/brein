# 0002. Java 25 and Spring Boot 4 for the API

**Status:** Accepted · 2026-12-17

## Context
The team's other products (eQMS, Affix, AtlasNGO) are Java/Spring with Maven. Company Brain needs mature security, transactions and long-term support.

## Decision
Java 25 LTS, Spring Boot 4.2 (Spring Security 7, Jackson 3), Maven with the wrapper (`./mvnw`). Virtual threads are on. Testcontainers runs integration tests against real Postgres and Redis.

## Consequences
- Same tooling, CI and operations knowledge as the other products.
- Jackson 3 lives in the `tools.jackson` package; examples written for Jackson 2 need adjusting.
- Spring Boot 4's starters are modular: Flyway, for example, needs `spring-boot-starter-flyway`.
