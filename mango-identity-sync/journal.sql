CREATE TABLE IF NOT EXISTS username_jobs (
 id uuid PRIMARY KEY,
 subject text NOT NULL,
 state text NOT NULL CHECK(state IN ('preparing','applying','finalizing','aborting','complete','failed')),
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS username_jobs_one_pending ON username_jobs(subject) WHERE state NOT IN ('complete','failed');
CREATE INDEX IF NOT EXISTS username_jobs_history ON username_jobs(subject,created_at DESC);
