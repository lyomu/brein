package com.companybrain.work;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/work")
class WorkController {
  private final Projects projects;
  private final Tasks tasks;
  private final Plan plan;
  private final Workflows workflows;
  private final ProjectDocuments documents;
  private final TaskFollowers followers;
  private final TaskViews views;
  private final ProjectActivity activity;
  private final ProjectAgent agent;
  private final TaskTrash trash;
  private final CommentAssignments commentAssignments;

  WorkController(Projects projects, Tasks tasks, Plan plan, Workflows workflows, ProjectDocuments documents, TaskFollowers followers, TaskViews views,
      ProjectActivity activity, ProjectAgent agent, TaskTrash trash, CommentAssignments commentAssignments) {
    this.trash = trash;
    this.commentAssignments = commentAssignments;
    this.activity = activity;
    this.agent = agent;
    this.followers = followers;
    this.views = views;
    this.documents = documents;
    this.workflows = workflows;
    this.projects = projects;
    this.tasks = tasks;
    this.plan = plan;
  }

  record CreateProject(
      @Nullable @Size(max = 6) String key,
      @Nullable @Size(max = 120) String name,
      @Nullable @Size(max = 5000) String description,
      @Nullable UUID departmentId,
      @Nullable @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      @Nullable LocalDate startDate,
      @Nullable LocalDate targetDate,
      @Nullable List<String> labels,
      @Nullable @Schema(minimum = "0", maximum = "4") Integer priority,
      @Nullable @Size(max = 40) String icon,
      @Nullable @Size(max = 20) String color,
      @Nullable @Size(max = 255) String summary,
      @Nullable Boolean draft,
      @Nullable @Size(max = 100) List<UUID> memberIds,
      @Nullable @Size(max = 10) List<UUID> goalIds) {}

  record UpdateProject(
      @Nullable @Size(max = 120) String name,
      @Nullable @Size(max = 5000) String description,
      @Nullable @Schema(allowableValues = {"planned", "active", "paused", "done", "cancelled"}) String status,
      @Nullable UUID departmentId,
      @Nullable Boolean clearDepartment,
      @Nullable LocalDate startDate,
      @Nullable LocalDate targetDate,
      @Nullable UUID ownerId,
      @Nullable List<String> labels,
      @Nullable @Size(max = 6) String key,
      @Nullable @Schema(minimum = "0", maximum = "4") Integer priority,
      @Nullable @Size(max = 40) String icon,
      @Nullable @Size(max = 20) String color,
      @Nullable @Size(max = 255) String summary,
      @Nullable Boolean draft,
      @Nullable @Size(max = 100) List<UUID> memberIds,
      @Nullable @Size(max = 10) List<UUID> goalIds,
      @Nullable Boolean clearStartDate,
      @Nullable Boolean clearTargetDate) {}

  record ProjectCommentRequest(@NotBlank @Size(max = 10000) String body) {}

  record ProjectAgentRequest(@Valid @Size(min = 1, max = 20) List<ProjectAgent.ProjectAgentTurn> turns) {}

  record ShareProject(
      @NotBlank @Schema(allowableValues = {"none", "viewer", "commenter", "editor"}) String workspaceAccess,
      @Valid List<Projects.WorkGrantRequest> grants) {}

  record CreateTask(
      @NotBlank @Size(max = 300) String title,
      @Nullable UUID parentId,
      @Nullable @Size(max = 20000) String description,
      @Nullable String status,
      @Nullable Integer priority,
      @Nullable UUID assigneeId,
      @Nullable LocalDate dueDate,
      @Nullable List<String> labels,
      @Nullable @Schema(allowableValues = {"membership", "agent"}) String assigneeType,
      @Nullable @Schema(allowableValues = {"task", "story", "bug", "epic"}) String kind,
      @Nullable LocalDate startDate,
      @Nullable UUID milestoneId,
      @Nullable UUID sprintId) {}

  record UpdateTask(
      @Nullable @Size(max = 300) String title,
      @Nullable @Size(max = 20000) String description,
      @Nullable String status,
      @Nullable Integer priority,
      @Nullable UUID assigneeId,
      @Nullable Boolean clearAssignee,
      @Nullable LocalDate dueDate,
      @Nullable Boolean clearDueDate,
      @Nullable List<String> labels,
      @Nullable UUID milestoneId,
      @Nullable Boolean clearMilestone,
      @Nullable @Schema(allowableValues = {"membership", "agent"}) String assigneeType,
      @Nullable @Schema(allowableValues = {"task", "story", "bug", "epic"}) String kind,
      @Nullable UUID sprintId,
      @Nullable Boolean clearSprint,
      @Nullable LocalDate startDate,
      @Nullable Boolean clearStartDate) {}

  record MoveTask(
      @NotBlank String status,
      double position) {}

  record AddDependency(@jakarta.validation.constraints.NotNull UUID blockedByTaskId) {}

  record CreateMilestone(@NotBlank @Size(max = 120) String name, @Nullable @Size(max = 2000) String description, @Nullable LocalDate dueDate) {}

  record UpdateMilestone(
      @Nullable @Size(max = 120) String name,
      @Nullable @Size(max = 2000) String description,
      @Nullable LocalDate dueDate,
      @Nullable Boolean clearDueDate,
      @Nullable @Schema(allowableValues = {"open", "reached"}) String status) {}

  record CreateWorkflow(@jakarta.validation.constraints.NotNull UUID departmentId) {}

  record SaveWorkflow(@Nullable @Size(max = 80) String name, @Valid List<Workflows.StatusInput> statuses, @Valid @Nullable List<Workflows.StatusMove> moves) {}

  record AttachPage(@jakarta.validation.constraints.NotNull UUID pageId) {}

  record AddComment(@NotBlank @Size(max = 20000) String body, @Nullable UUID assigneeId) {}

  /** Gives a comment to a person; null clears it. */
  record AssignComment(@Nullable UUID assigneeId) {}

  record ResolveComment(boolean resolved) {}

  record SaveView(@Nullable @Size(max = 80) String name, @Nullable java.util.Map<String, Object> query, @Nullable Boolean shared) {}

  // ---- Projects ----

  @GetMapping("/projects")
  List<Projects.WorkProject> listProjects(@RequestParam(defaultValue = "false") boolean archived) {
    return projects.list(archived);
  }

  @PostMapping("/projects")
  @ResponseStatus(HttpStatus.CREATED)
  Projects.WorkProject createProject(@Valid @RequestBody CreateProject req,
      @Nullable @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey) {
    return projects.create(req.key(), req.name(), req.description(), req.departmentId(), req.workspaceAccess(),
        req.startDate(), req.targetDate(), req.labels(),
        new Projects.ProjectExtras(req.priority(), req.icon(), req.color(), req.summary(), Boolean.TRUE.equals(req.draft()),
            req.memberIds(), req.goalIds()),
        idempotencyKey);
  }

  @GetMapping("/projects/drafts")
  List<Projects.WorkProject> projectDrafts() {
    return projects.drafts();
  }

  @DeleteMapping("/projects/{id}/draft")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void discardProjectDraft(@PathVariable UUID id) {
    projects.discardDraft(id);
  }

  @GetMapping("/features")
  ProjectAgent.WorkFeatures features() {
    return agent.features();
  }

  @PostMapping("/projects/agent")
  ProjectAgent.ProjectAgentReply projectAgent(@Valid @RequestBody ProjectAgentRequest req) {
    return agent.next(req.turns());
  }

  @GetMapping("/projects/{id}/progress")
  ProjectActivity.ProjectProgress projectProgress(@PathVariable UUID id) {
    return activity.progress(id);
  }

  @GetMapping("/projects/{id}/activity")
  List<ProjectActivity.ProjectActivityEntry> projectActivity(@PathVariable UUID id, @RequestParam(defaultValue = "100") int limit) {
    return activity.activity(id, limit);
  }

  @PostMapping("/projects/{id}/comments")
  @ResponseStatus(HttpStatus.CREATED)
  ProjectActivity.ProjectActivityEntry commentOnProject(@PathVariable UUID id, @Valid @RequestBody ProjectCommentRequest req) {
    return activity.comment(id, req.body());
  }

  @DeleteMapping("/projects/{id}/comments/{commentId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteProjectComment(@PathVariable UUID id, @PathVariable UUID commentId) {
    activity.deleteComment(id, commentId);
  }

  @GetMapping("/projects/{id}")
  Projects.WorkProject getProject(@PathVariable UUID id) {
    return projects.get(id);
  }

  @PatchMapping("/projects/{id}")
  Projects.WorkProject updateProject(@PathVariable UUID id, @Valid @RequestBody UpdateProject req) {
    return projects.update(id, req.name(), req.description(), req.status(), req.departmentId(), Boolean.TRUE.equals(req.clearDepartment()),
        req.startDate(), req.targetDate(), req.ownerId(), req.labels(),
        new Projects.ProjectChanges(req.key(), req.priority(), req.icon(), req.color(), req.summary(), req.draft(), req.memberIds(),
            req.goalIds(), Boolean.TRUE.equals(req.clearStartDate()), Boolean.TRUE.equals(req.clearTargetDate())));
  }

  @PostMapping("/projects/{id}/archive")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void archiveProject(@PathVariable UUID id) {
    projects.archive(id, true);
  }

  @PostMapping("/projects/{id}/restore")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void restoreProject(@PathVariable UUID id) {
    projects.archive(id, false);
  }

  @GetMapping("/projects/{id}/sharing")
  Projects.WorkProjectSharing sharing(@PathVariable UUID id) {
    return projects.sharing(id);
  }

  @PutMapping("/projects/{id}/sharing")
  Projects.WorkProjectSharing share(@PathVariable UUID id, @Valid @RequestBody ShareProject req) {
    return projects.share(id, req.workspaceAccess(), req.grants() == null ? List.of() : req.grants());
  }

  // ---- Tasks ----

  @GetMapping("/projects/{id}/tasks")
  List<Tasks.WorkTask> listTasks(@PathVariable UUID id, @Nullable @RequestParam(required = false) String status,
      @Nullable @RequestParam(required = false) UUID assigneeId, @Nullable @RequestParam(required = false) UUID parentId,
      @RequestParam(defaultValue = "false") boolean topLevel,
      @Nullable @RequestParam(required = false) String q,
      @Nullable @RequestParam(required = false) List<String> statuses,
      @Nullable @RequestParam(required = false) @Schema(description = "Member or agent ids, \"me\" or \"none\"") List<String> assignees,
      @Nullable @RequestParam(required = false) List<Integer> priorities,
      @Nullable @RequestParam(required = false) List<String> kinds,
      @Nullable @RequestParam(required = false) List<String> labels,
      @Nullable @RequestParam(required = false) LocalDate dueFrom,
      @Nullable @RequestParam(required = false) LocalDate dueTo) {
    return tasks.list(id, status, assigneeId, parentId, topLevel, new Tasks.Filter(q, orNone(statuses), orNone(assignees), orNone(priorities),
        orNone(kinds), orNone(labels), dueFrom, dueTo));
  }

  private static <T> List<T> orNone(@Nullable List<T> list) {
    return list == null ? List.of() : list;
  }

  @PostMapping("/projects/{id}/tasks")
  @ResponseStatus(HttpStatus.CREATED)
  Tasks.WorkTask createTask(@PathVariable UUID id, @Valid @RequestBody CreateTask req,
      @Nullable @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey) {
    return tasks.create(id, req.title(), req.parentId(), req.description(), req.status(), req.priority(), req.assigneeId(),
        req.dueDate(), req.labels(), idempotencyKey,
        new Tasks.NewTaskExtras(req.assigneeType(), req.kind(), req.startDate(), req.milestoneId(), req.sprintId()));
  }

  @GetMapping("/tasks/by-key/{key}")
  Tasks.WorkTask getTaskByKey(@PathVariable String key) {
    return tasks.byKey(key);
  }

  @GetMapping("/tasks/{id}")
  Tasks.WorkTask getTask(@PathVariable UUID id) {
    return tasks.get(id);
  }

  @PatchMapping("/tasks/{id}")
  Tasks.WorkTask updateTask(@PathVariable UUID id, @Valid @RequestBody UpdateTask req) {
    return tasks.update(id, new Tasks.Patch(req.title(), req.description(), req.status(), req.priority(), req.assigneeId(),
        Boolean.TRUE.equals(req.clearAssignee()), req.dueDate(), Boolean.TRUE.equals(req.clearDueDate()), req.labels(),
        req.milestoneId(), Boolean.TRUE.equals(req.clearMilestone()), req.assigneeType(), req.kind(), req.sprintId(),
        Boolean.TRUE.equals(req.clearSprint()), req.startDate(), Boolean.TRUE.equals(req.clearStartDate())));
  }

  @PostMapping("/tasks/{id}/move")
  Tasks.WorkTask moveTask(@PathVariable UUID id, @Valid @RequestBody MoveTask req) {
    return tasks.move(id, req.status(), req.position());
  }

  @DeleteMapping("/tasks/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteTask(@PathVariable UUID id) {
    tasks.delete(id);
  }

  /** Deleted tasks from projects you can open, with who deleted them, when, and when they go for good (B1-3). */
  @GetMapping("/trash")
  List<TaskTrash.TrashedTask> trash() {
    return trash.list();
  }

  /** Brings a deleted task back with the subtasks deleted along with it. */
  @PostMapping("/trash/{id}/restore")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void restoreTask(@PathVariable UUID id) {
    trash.restore(id);
  }

  @GetMapping("/tasks/{id}/comments")
  List<Tasks.WorkComment> comments(@PathVariable UUID id) {
    return tasks.comments(id);
  }

  @PostMapping("/tasks/{id}/comments")
  @ResponseStatus(HttpStatus.CREATED)
  Tasks.WorkComment addComment(@PathVariable UUID id, @Valid @RequestBody AddComment req) {
    return tasks.comment(id, req.body(), req.assigneeId());
  }

  @PatchMapping("/comments/{id}")
  Tasks.WorkComment editComment(@PathVariable UUID id, @Valid @RequestBody AddComment req) {
    return tasks.editComment(id, req.body());
  }

  @PutMapping("/comments/{id}/assignee")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void assignComment(@PathVariable UUID id, @RequestBody AssignComment req) {
    commentAssignments.assign(id, req.assigneeId());
  }

  @PutMapping("/comments/{id}/resolved")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void resolveComment(@PathVariable UUID id, @RequestBody ResolveComment req) {
    commentAssignments.resolve(id, req.resolved());
  }

  /** Open comments given to the signed-in person, across the projects they can open (B1-4). */
  @GetMapping("/comments/assigned")
  List<CommentAssignments.AssignedComment> assignedComments() {
    return commentAssignments.mine(200);
  }

  @DeleteMapping("/comments/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteComment(@PathVariable UUID id) {
    tasks.deleteComment(id);
  }

  // ---- Followers, saved views and agents ----

  @GetMapping("/tasks/{id}/followers")
  TaskFollowers.WorkFollowers taskFollowers(@PathVariable UUID id) {
    return followers.list(id);
  }

  @PutMapping("/tasks/{id}/followers/me")
  TaskFollowers.WorkFollowers follow(@PathVariable UUID id) {
    return followers.follow(id, true);
  }

  @DeleteMapping("/tasks/{id}/followers/me")
  TaskFollowers.WorkFollowers unfollow(@PathVariable UUID id) {
    return followers.follow(id, false);
  }

  @GetMapping("/projects/{id}/views")
  List<TaskViews.WorkSavedView> savedViews(@PathVariable UUID id) {
    return views.list(id);
  }

  @PostMapping("/projects/{id}/views")
  @ResponseStatus(HttpStatus.CREATED)
  TaskViews.WorkSavedView saveView(@PathVariable UUID id, @Valid @RequestBody SaveView req) {
    return views.create(id, req.name() == null ? "" : req.name(), req.query(), Boolean.TRUE.equals(req.shared()));
  }

  @PatchMapping("/views/{id}")
  TaskViews.WorkSavedView updateView(@PathVariable UUID id, @Valid @RequestBody SaveView req) {
    return views.update(id, req.name(), req.query(), req.shared());
  }

  @DeleteMapping("/views/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteView(@PathVariable UUID id) {
    views.delete(id);
  }

  /** Agents the signed-in person may give tasks to. */
  @GetMapping("/agents")
  List<TaskAgents.AssignableAgent> assignableAgents() {
    return tasks.assignableAgents();
  }

  @GetMapping("/tasks/{id}/agent-runs")
  List<TaskAgents.AgentWork> agentWork(@PathVariable UUID id) {
    return tasks.agentWork(id);
  }

  /** Asks the task's agent to look at it again. */
  @PostMapping("/tasks/{id}/agent-runs")
  List<TaskAgents.AgentWork> askAgentAgain(@PathVariable UUID id) {
    return tasks.askAgentAgain(id);
  }

  @GetMapping("/tasks/{id}/events")
  List<Tasks.WorkTaskEvent> events(@PathVariable UUID id) {
    return tasks.history(id);
  }

  @GetMapping("/my-tasks")
  List<Tasks.WorkTask> myTasks(@RequestParam(defaultValue = "false") boolean includeDone) {
    return tasks.mine(includeDone);
  }

  @GetMapping("/activity")
  List<Tasks.WorkActivity> activity(@RequestParam(defaultValue = "8") int limit) {
    return tasks.recentActivity(limit);
  }

  // ---- Dependencies and milestones ----

  @GetMapping("/tasks/{id}/dependencies")
  Plan.Dependencies dependencies(@PathVariable UUID id) {
    return plan.dependencies(id);
  }

  @PostMapping("/tasks/{id}/dependencies")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void addDependency(@PathVariable UUID id, @Valid @RequestBody AddDependency req) {
    plan.addBlocker(id, req.blockedByTaskId());
  }

  @DeleteMapping("/tasks/{id}/dependencies/{blockerId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeDependency(@PathVariable UUID id, @PathVariable UUID blockerId) {
    plan.removeBlocker(id, blockerId);
  }

  @GetMapping("/projects/{id}/milestones")
  List<Plan.Milestone> milestones(@PathVariable UUID id) {
    return plan.milestones(id);
  }

  @PostMapping("/projects/{id}/milestones")
  @ResponseStatus(HttpStatus.CREATED)
  Plan.Milestone createMilestone(@PathVariable UUID id, @Valid @RequestBody CreateMilestone req) {
    return plan.createMilestone(id, req.name(), req.description(), req.dueDate());
  }

  @PatchMapping("/milestones/{id}")
  Plan.Milestone updateMilestone(@PathVariable UUID id, @Valid @RequestBody UpdateMilestone req) {
    return plan.updateMilestone(id, req.name(), req.description(), req.dueDate(), Boolean.TRUE.equals(req.clearDueDate()), req.status());
  }

  @DeleteMapping("/milestones/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteMilestone(@PathVariable UUID id) {
    plan.deleteMilestone(id);
  }

  // ---- Workflows ----

  @GetMapping("/workflows")
  List<Workflows.Workflow> workflows() {
    return workflows.list();
  }

  @PostMapping("/workflows")
  @ResponseStatus(HttpStatus.CREATED)
  Workflows.Workflow createWorkflow(@Valid @RequestBody CreateWorkflow req) {
    return workflows.createForDepartment(req.departmentId());
  }

  @PutMapping("/workflows/{id}")
  Workflows.Workflow saveWorkflow(@PathVariable UUID id, @Valid @RequestBody SaveWorkflow req) {
    return workflows.save(id, req.name(), req.statuses(), req.moves());
  }

  @DeleteMapping("/workflows/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteWorkflow(@PathVariable UUID id) {
    workflows.deleteForDepartment(id);
  }

  @GetMapping("/projects/{id}/statuses")
  List<Workflows.WorkflowStatus> statuses(@PathVariable UUID id) {
    return workflows.statusesOfProject(id);
  }

  // ---- Documents (wiki pages attached to a project) ----

  @GetMapping("/projects/{id}/documents")
  List<ProjectDocuments.Document> documents(@PathVariable UUID id) {
    return documents.list(id);
  }

  @PostMapping("/projects/{id}/documents")
  @ResponseStatus(HttpStatus.CREATED)
  ProjectDocuments.Document attach(@PathVariable UUID id, @Valid @RequestBody AttachPage req) {
    return documents.add(id, req.pageId());
  }

  @DeleteMapping("/projects/{id}/documents/{pageId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void detach(@PathVariable UUID id, @PathVariable UUID pageId) {
    documents.remove(id, pageId);
  }

  @GetMapping("/pages/{pageId}/projects")
  List<ProjectDocuments.LinkedProject> projectsOfPage(@PathVariable UUID pageId) {
    return documents.projectsOf(pageId);
  }
}
