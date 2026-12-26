package com.companybrain.wiki;

import com.companybrain.files.FileSubjects;
import com.companybrain.shared.CurrentUser;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Files on a page (pictures, video, audio and attachments in its blocks): the page's own sharing decides who may see and add them. */
@Component
class WikiFiles implements FileSubjects {
  private final WikiAccess access;
  private final WikiExtras extras;

  WikiFiles(WikiAccess access, WikiExtras extras) {
    this.access = access;
    this.extras = extras;
  }

  @Override
  public Set<String> types() {
    return Set.of("wiki_page");
  }

  @Override
  public void requireView(String type, UUID id) {
    access.require(id, CurrentUser.require().membershipId(), WikiAccess.VIEWER, true);
  }

  @Override
  public void requireEdit(String type, UUID id) {
    access.require(id, CurrentUser.require().membershipId(), WikiAccess.EDITOR, false);
    extras.requireUnlocked(id);
  }
}
