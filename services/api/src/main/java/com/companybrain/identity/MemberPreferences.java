package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * A person's own choices for the company they're in (B3-7), saved to their account so they follow
 * them to any device. Each membership has its own row, so a second company keeps its own layout.
 * These choices tidy the menu; roles still decide what someone can open.
 */
@Service
@Transactional
public class MemberPreferences {
  /**
   * The order of the areas and the ones moved to More. Areas the browser doesn't know are ignored
   * there, and areas added in later releases, missing from both lists, show in their default place.
   */
  public record Navigation(List<String> order, List<String> hidden) {}

  static final Navigation DEFAULT_NAVIGATION = new Navigation(List.of(), List.of());
  private static final Pattern AREA = Pattern.compile("^[a-z][a-z0-9_-]{0,39}$");
  private static final int MAX_AREAS = 40;
  private static final String NAVIGATION = "navigation";

  private final JdbcClient jdbc;
  private final JsonMapper json;

  MemberPreferences(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @Transactional(readOnly = true)
  public Navigation navigation() {
    var me = CurrentUser.require();
    return jdbc.sql("select value::text from member_preferences where membership_id = ? and key = ?").params(me.membershipId(), NAVIGATION)
        .query(String.class).optional().map(v -> json.readValue(v, Navigation.class)).map(MemberPreferences::clean).orElse(DEFAULT_NAVIGATION);
  }

  public Navigation saveNavigation(Navigation layout) {
    var me = CurrentUser.require();
    var clean = check(layout);
    jdbc.sql("""
            insert into member_preferences (tenant_id, membership_id, key, value) values (?, ?, ?, cast(? as jsonb))
            on conflict (tenant_id, membership_id, key) do update set value = excluded.value, updated_at = now()""")
        .params(TenantContext.require(), me.membershipId(), NAVIGATION, json.writeValueAsString(clean)).update();
    return clean;
  }

  /** Back to the default layout. */
  public Navigation resetNavigation() {
    var me = CurrentUser.require();
    jdbc.sql("delete from member_preferences where membership_id = ? and key = ?").params(me.membershipId(), NAVIGATION).update();
    return DEFAULT_NAVIGATION;
  }

  private static Navigation check(Navigation layout) {
    var order = layout.order() == null ? List.<String>of() : layout.order();
    var hidden = layout.hidden() == null ? List.<String>of() : layout.hidden();
    if (order.size() > MAX_AREAS || hidden.size() > MAX_AREAS || !order.stream().allMatch(MemberPreferences::isArea)
        || !hidden.stream().allMatch(MemberPreferences::isArea)) {
      throw ApiException.badRequest("bad_navigation", "That menu layout can't be saved.");
    }
    return clean(new Navigation(order, hidden));
  }

  private static boolean isArea(String id) {
    return id != null && AREA.matcher(id).matches();
  }

  private static Navigation clean(Navigation n) {
    return new Navigation(n.order().stream().filter(MemberPreferences::isArea).distinct().toList(),
        n.hidden().stream().filter(MemberPreferences::isArea).distinct().toList());
  }
}
