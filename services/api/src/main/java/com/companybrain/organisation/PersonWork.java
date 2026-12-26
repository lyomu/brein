package com.companybrain.organisation;

import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * Projects and tasks for the Work tab of a profile and for department and team pages. The work module
 * implements it, so this module doesn't depend on work. Everything is filtered by what the viewer may
 * open: a project the viewer can't see is never listed, not even by name.
 */
public interface PersonWork {
  record PersonProject(UUID id, String key, String name, @Nullable String icon, @Nullable String color, String status, String role) {}

  record PersonTask(UUID id, String key, String title, String status, @Nullable LocalDate dueDate, UUID projectId, String projectName) {}

  /** Projects this person leads or is a member of, that the viewer can open. */
  List<PersonProject> projectsOf(UUID membershipId, UUID viewer);

  /** This person's open tasks in projects the viewer can open, soonest due first. */
  List<PersonTask> openTasksOf(UUID membershipId, UUID viewer, int limit);

  /** Projects shared with any of these teams or belonging to any of these departments, that the viewer can open. */
  List<PersonProject> projectsOfUnits(Collection<UUID> teamIds, Collection<UUID> departmentIds, UUID viewer);
}
