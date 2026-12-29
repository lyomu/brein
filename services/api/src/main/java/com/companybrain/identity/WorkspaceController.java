package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Workspace settings, the security policy and the logo (ADR 0033 update). */
@RestController
@RequestMapping("/api/v1/workspace")
class WorkspaceController {
  private final WorkspaceSettings settings;
  private final WorkspaceSetup setup;
  private final SessionAuth sessions;
  private final CbProperties props;

  WorkspaceController(WorkspaceSettings settings, WorkspaceSetup setup, SessionAuth sessions, CbProperties props) {
    this.settings = settings;
    this.setup = setup;
    this.sessions = sessions;
    this.props = props;
  }

  record SignedOut(java.time.Instant at) {}

  record SkipSetupStep(boolean skip) {}

  record DismissSetup(boolean forGood) {}

  /** How far setting up the workspace has got, for the banner and the setup page. Owners and admins only. */
  @GetMapping("/setup")
  WorkspaceSetup.SetupProgress workspaceSetup() {
    return setup.progress();
  }

  @PostMapping("/setup/steps/{key}/skip")
  WorkspaceSetup.SetupProgress skipSetupStep(@PathVariable String key, @RequestBody SkipSetupStep body) {
    return setup.skip(key, body.skip());
  }

  /** Puts the setup reminder away for a week, or for good. */
  @PostMapping("/setup/dismiss")
  WorkspaceSetup.SetupProgress dismissSetup(@RequestBody DismissSetup body) {
    return setup.dismiss(body.forGood());
  }

  @PostMapping("/setup/remind")
  WorkspaceSetup.SetupProgress remindSetup() {
    return setup.remindAgain();
  }

  @GetMapping("/settings")
  WorkspaceSettings.WorkspaceGeneral workspaceSettings() {
    return settings.general();
  }

  @PutMapping("/settings")
  WorkspaceSettings.WorkspaceGeneral updateWorkspaceSettings(@RequestBody WorkspaceSettings.WorkspaceGeneralUpdate body) {
    return settings.updateGeneral(body);
  }

  @GetMapping("/security")
  WorkspaceSettings.WorkspaceSecurity workspaceSecurity(HttpServletRequest http) {
    return settings.security(IpRules.clientIp(http, props));
  }

  @PutMapping("/security")
  WorkspaceSettings.WorkspaceSecurity updateWorkspaceSecurity(@RequestBody WorkspaceSettings.WorkspaceSecurityUpdate body, HttpServletRequest http) {
    return settings.updateSecurity(body, IpRules.clientIp(http, props));
  }

  /** Everyone else is signed out; the caller stays signed in with a session that starts now. */
  @PostMapping("/security/sign-out-everyone")
  SignedOut signOutEveryone(HttpServletRequest http, HttpServletResponse res) {
    var at = settings.signOutEveryone();
    var me = CurrentUser.require();
    // On the shared address only this company is stamped again; the caller's other companies are untouched (ADR 0052).
    if (com.companybrain.tenancy.WorkspacePath.opened(http)) CompanySessions.reopenedAt(http, me.tenantId(), at);
    else sessions.signIn(http, res, me.resignedAt(at), Authorities.TENANT_USER);
    return new SignedOut(at);
  }

  /** The logo, for anyone signed in to the workspace. Served as a picture that can run nothing. */
  @GetMapping("/logo")
  ResponseEntity<byte[]> logo(@RequestParam(required = false) Integer v) {
    var logo = settings.logo();
    if (logo == null) throw ApiException.notFound("This workspace has no logo.");
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(logo.contentType()))
        .cacheControl(v == null ? CacheControl.noCache() : CacheControl.maxAge(java.time.Duration.ofDays(30)).cachePrivate())
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .header("X-Content-Type-Options", "nosniff")
        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"logo\"")
        .body(logo.bytes());
  }

  @PostMapping(value = "/logo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  WorkspaceSettings.WorkspaceGeneral uploadLogo(@RequestParam("file") MultipartFile file) throws IOException {
    if (file.getSize() > WorkspaceSettings.MAX_LOGO_BYTES) throw ApiException.badRequest("invalid_logo", "Use a picture of up to 256 KB.");
    return settings.setLogo(file.getBytes());
  }

  @DeleteMapping("/logo")
  WorkspaceSettings.WorkspaceGeneral removeLogo() {
    return settings.removeLogo();
  }
}
