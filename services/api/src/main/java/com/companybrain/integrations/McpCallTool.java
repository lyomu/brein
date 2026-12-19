package com.companybrain.integrations;

import com.companybrain.orchestrator.AiTool;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * Lets an agent propose a call to a tool on a connected MCP server. It is a change-kind tool: a person
 * must approve each call before it runs, and a manager must have allowed that exact tool (ADR 0034).
 */
@Component
class McpCallTool implements AiTool {
  private final Mcp mcp;

  McpCallTool(Mcp mcp) {
    this.mcp = mcp;
  }

  @Override
  public String name() {
    return "call_connected_tool";
  }

  @Override
  public String description() {
    return "Propose a call to a tool on a connected outside server (MCP). A person must approve it first. Only tools a manager has switched on can be called.";
  }

  @Override
  public Kind kind() {
    return Kind.CHANGE;
  }

  @Override
  public Map<String, Object> inputSchema() {
    var props = new LinkedHashMap<String, Object>();
    props.put("server", Map.of("type", "string", "description", "The connected server's name."));
    props.put("tool", Map.of("type", "string", "description", "The tool to call."));
    props.put("arguments", Map.of("type", "object", "description", "The tool's arguments."));
    return Map.of("type", "object", "properties", props, "required", List.of("server", "tool"));
  }

  @SuppressWarnings("unchecked")
  @Override
  public String run(Map<String, Object> input) {
    Object args = input.get("arguments");
    return mcp.call(String.valueOf(input.get("server")), String.valueOf(input.get("tool")), args instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of());
  }
}
