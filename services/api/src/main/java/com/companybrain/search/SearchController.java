package com.companybrain.search;

import com.companybrain.access.Principal;
import com.companybrain.shared.CurrentUser;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Workspace search for the signed-in person: only what they may open comes back. */
@RestController
@RequestMapping("/api/v1")
class SearchController {
  private final Search search;

  SearchController(Search search) {
    this.search = search;
  }

  @GetMapping("/search")
  Search.SearchResults search(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(required = false) List<String> types,
      @RequestParam(defaultValue = "20") int limit) {
    var me = CurrentUser.require();
    return search.search(List.of(Principal.membership(me.membershipId())), q, types, limit);
  }
}
