-- Optional ecosystem integration. Render __LINK_TABLE__, __LINK_COLUMN__ and
-- __BROKER_ROLE__ from a fixed adapter allowlist, never from an HTTP request.
-- No user data is migrated or matched by username/email.
CREATE TABLE IF NOT EXISTS public.mango_username_reservations (
 name text PRIMARY KEY CHECK (name=lower(name)),
 operation uuid NOT NULL,
 user_id text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.mango_username_managed (
 user_id text PRIMARY KEY,
 issuer text NOT NULL,
 subject text NOT NULL
);
REVOKE ALL ON public.mango_username_reservations, public.mango_username_managed FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.mango_username_reservations, public.mango_username_managed TO __BROKER_ROLE__;
GRANT SELECT(id,username),UPDATE(username) ON public.users TO __BROKER_ROLE__;
GRANT SELECT ON public.__LINK_TABLE__ TO __BROKER_ROLE__;

CREATE OR REPLACE FUNCTION public.mango_username_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF TG_OP='UPDATE' AND NEW.username::text=OLD.username::text THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(lower(NEW.username::text),72813));
 IF EXISTS(SELECT 1 FROM public.mango_username_reservations r WHERE r.name=lower(NEW.username::text) AND r.user_id<>NEW.id::text) THEN
  RAISE EXCEPTION 'Username reserved' USING ERRCODE='23505';
 END IF;
 IF TG_OP='UPDATE' AND session_user<>'__BROKER_ROLE__' AND (
  EXISTS(SELECT 1 FROM public.mango_username_reservations r WHERE r.user_id=OLD.id::text)
  OR EXISTS(SELECT 1 FROM public.mango_username_managed m JOIN public.__LINK_TABLE__ l ON l.__LINK_COLUMN__::text=m.user_id AND l.issuer=m.issuer AND l.subject=m.subject WHERE m.user_id=OLD.id::text)
 ) THEN
  RAISE EXCEPTION 'Username is managed through Mango ID' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END $guard$;
DROP TRIGGER IF EXISTS mango_username_guard ON public.users;
CREATE TRIGGER mango_username_guard BEFORE INSERT OR UPDATE OF username ON public.users FOR EACH ROW EXECUTE FUNCTION public.mango_username_guard();
REVOKE ALL ON FUNCTION public.mango_username_guard() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.mango_username_link_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 -- An account may be unlinked normally, but not in the middle of a rename.
 IF TG_OP='UPDATE' AND NEW.issuer=OLD.issuer AND NEW.subject=OLD.subject AND NEW.__LINK_COLUMN__=OLD.__LINK_COLUMN__ THEN RETURN NEW; END IF;
 PERFORM 1 FROM public.users WHERE id=OLD.__LINK_COLUMN__ FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.mango_username_reservations WHERE user_id=OLD.__LINK_COLUMN__::text) THEN
  RAISE EXCEPTION 'Username synchronization in progress; retry unlink later' USING ERRCODE='P0001';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;
DROP TRIGGER IF EXISTS mango_username_link_guard ON public.__LINK_TABLE__;
CREATE TRIGGER mango_username_link_guard BEFORE DELETE OR UPDATE ON public.__LINK_TABLE__ FOR EACH ROW EXECUTE FUNCTION public.mango_username_link_guard();
REVOKE ALL ON FUNCTION public.mango_username_link_guard() FROM PUBLIC;
