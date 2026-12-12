# Setup in small parts (for phones)

Same SQL as `../01_setup.sql` to `../04_setup.sql`, cut into 9 parts of about 14 KB each,
because the Supabase SQL Editor on a phone cuts a paste at about 20 KB.

Run `part01.sql` to `part09.sql` in a new query each, **in order, each once**. The last line of every part is `commit;`.
Each part is one transaction: on an error nothing from that part is saved, so fix it and run the same part again.
Part 09 returns one row (profiles created for people who signed in before setup).
Tested on Postgres 16: all 9 parts in order record 11 migrations.
