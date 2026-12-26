-- A profile photo must be a file of the same workspace: the link carries tenant_id, like every other link between
-- workspace tables (release gate). Deleting the file clears only the photo, never the profile's tenant.
alter table employee_profiles drop constraint employee_profiles_photo_file_id_fkey;
alter table employee_profiles
  add constraint employee_profiles_photo_file_id_fkey
  foreign key (tenant_id, photo_file_id) references record_files (tenant_id, id) on delete set null (photo_file_id);
