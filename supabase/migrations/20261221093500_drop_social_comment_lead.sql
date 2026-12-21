-- Harshid: post comments should not become leads (21 Dec). Remove the unused comment-capture function.
drop function if exists public.social_comment_lead(text,text,text,text,text,text,timestamptz);
