-- One contact per email per user. Remove existing duplicates before applying.
create unique index contacts_user_email_uniq on public.contacts (user_id, lower(email)) where email is not null;
