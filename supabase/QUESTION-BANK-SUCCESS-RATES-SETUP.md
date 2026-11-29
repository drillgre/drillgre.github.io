# Question Bank success-rate migration



## Per-question success rates

After applying `question-bank-attempt-tracking-fix.sql`, run `question-bank-success-rates.sql`. This adds a secure aggregate RPC that returns each published practice question's total submissions and percentage answered correctly. The Question Bank displays this as `N attempts · X% success` beside each question. The percentage is calculated across all recorded submissions for that question, not only the current learner's attempts. No learner-level information is exposed by the aggregate function.
