package com.companybrain.integrations;

import com.companybrain.automation.ActionHandler;
import java.util.Map;
import org.springframework.stereotype.Component;

/** The workflow builder's "send_chat_message" action: a message to Slack or Teams once the change that fired the rule has been saved. */
@Component
class MessageAction implements ActionHandler {
  private final Integrations integrations;

  MessageAction(Integrations integrations) {
    this.integrations = integrations;
  }

  @Override
  public String type() {
    return "send_chat_message";
  }

  @Override
  public String run(Map<String, Object> config, Map<String, Object> payload) {
    String text = String.valueOf(config.getOrDefault("text", "")).strip();
    for (var e : payload.entrySet()) text = text.replace("{{" + e.getKey() + "}}", String.valueOf(e.getValue()));
    Object channel = config.get("channel");
    return integrations.queueMessage(String.valueOf(config.get("provider")), channel == null ? null : String.valueOf(channel), text.strip());
  }
}
