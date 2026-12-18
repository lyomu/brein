/**
 * Company AI: answers a person's question from what that person may read, with a citation for
 * every claim. It retrieves through {@link com.companybrain.search.Search} (which filters by
 * permission in the query itself) before anything reaches a model, then asks the
 * {@link com.companybrain.ai.AiGateway} to answer from those sources only (ADR 0004, 0010, 0015).
 */
@org.springframework.modulith.ApplicationModule(displayName = "Assistant")
package com.companybrain.assistant;
