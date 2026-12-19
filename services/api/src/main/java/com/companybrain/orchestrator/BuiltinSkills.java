package com.companybrain.orchestrator;

import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** The first reviewed skills. Add new ones here; each is a few lines. */
@Configuration
class BuiltinSkills {
  @Bean
  Skill researchSkill() {
    return new Skill("research", "Answers a question by searching what you may read, then summarising with the places it came from.", "chat", "orchestrator.research",
        "You help a person find things out about their company. Use the tools to look things up, then answer briefly in plain text and say which items "
            + "(by title) your answer comes from. If the tools find nothing, say you could not find it. Never guess.",
        List.of("search_company", "recall_memory", "get_task"), 4, Validator.nonEmpty().and(Validator.maxChars(4_000)));
  }

  @Bean
  Skill myWeekSkill() {
    return new Skill("my-week", "Reads your open tasks and returns a short plan for the week as JSON: {\"summary\": text, \"focus\": [task keys]}.", "chat",
        "orchestrator.my-week",
        "You plan a person's week from their open tasks. Call my_tasks first. Answer with one JSON object only, with keys \"summary\" (two sentences) "
            + "and \"focus\" (an array of up to five task keys that matter most, overdue first). No other text.",
        List.of("my_tasks"), 3, Validator.jsonObject("summary", "focus"));
  }
}
