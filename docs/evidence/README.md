# Live-check evidence

Results of the live checks run before each pull request is merged, one folder per pull request and date (`pr-<number>-<YYYY-MM-DD>`).

- Each run writes its own files, named with the run, the screen width and the time (UTC), so a rerun never overwrites an earlier one.
- Every file comes from throwaway accounts (`example.invalid`) on an in-memory test server. No real account or data is involved.
- `.txt` files are the run's results; `.json` files are exports from the throwaway accounts; `.png` files are screenshots.
