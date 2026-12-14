-- SPECIAL EXERCISES, STEP 1 of 2: add the 'special' exercise category.
-- Run this FIRST, on its own, and wait for "Success". Postgres does not allow a new
-- enum value to be used in the same transaction that adds it, so step 2 is a separate file.
-- Safe to re-run.
alter type public.exercise_category add value if not exists 'special';
