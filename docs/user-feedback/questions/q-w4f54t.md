---
id: q-w4f54t
report: none
status: answered
acted: spya-cr9h5p, spya-sjywcf
asked: 2027-01-01
title: Server disks: what may I delete, and what should go to your laptop?
refs: docs/project/overseer.md § Keeping /home from filling · ~/.overseer/scratch
---
Both of the server's disks are about 78% full, and Faerest's films keep pausing for lack of room. Most of it turned out to be leftovers that nobody needs. Together, 1 and 2 would free about 68 GB. Answer like "1A 2A 3A 4A", or "all A".

1. Test logs, about 42 GB. Your local test copies of Spideryarn and Hello Zenno write down everything they do, and nothing ever clears it. May I empty those logs and set a limit so they can't grow like that again?
  A. Yes. No article, comment or account is touched, and the live website isn't involved. We only lose the old test logs.
  B. No, leave them.
  Recommendation: A.

2. Old temporary folders, about 26 GB. There are 922 folders nobody has touched for more than three days, and no program has any of them open. Most of the big ones hold pictures and half-made pieces from finished Faerest film jobs. May I delete them, and keep doing so for anything untouched for more than three days?
  A. Yes, after the Faerest session has looked through the list and moved out anything worth keeping.
  B. No, leave them.
  Recommendation: A.

3. Records of GPT's work, about 8.7 GB on the small disk. You already let me delete these after a week. May I move the ones older than a day to the big disk, every day?
  A. Yes. They are still deleted after a week, just from the other disk.
  B. Delete them after one day instead. It is simpler, but we could no longer look back at how a review was done.
  C. Leave it as it is.
  Recommendation: A.

4. To your laptop: your saved Claude conversations from this server, 1.3 GB. This is the only copy I know of, and you said you want to keep them. Should the session on your laptop fetch them?
  A. Yes, and it checks that every file arrived whole. The server's copy stays until you say otherwise.
  B. No, leave them only on the server.
  Recommendation: A.

Details

The 36 finished copies of the Faerest code, about 12 GB, are a separate question on the Faerest board, under Needs you.

1 is two things: 28 GB is a log database inside the local test system, and 14 GB is plain log files from the same programs. The test data itself is in another database and stays.

Nothing else needs to go to the laptop to make room. The finished Faerest films are about 4 GB, and can stay once the rest is cleared.

2, now looked through: the five folders with films worth keeping are moved somewhere safe first, along with about 1,440 small scripts and notes. You said on 1 January: "Perhaps keep some of the old takes of the sprites". So the Faerest session is choosing a few takes of each sprite that show how it changed, and those are kept too. The remaining trial films and measurements exist only in these folders and would be gone for good. Pictures and raw frames were not compared with anything, and folders under 50 MB have not been opened yet; each folder gets one more look just before it goes.

Greg, 2027-01-01 (`spya-cr9h5p`, then `spya-sjywcf`):

> (A) for all

> And maybe give Faerest a bit more room

The test logs are emptied (42 GB), and a daily job keeps them small and moves the GPT records. The temporary folders go once the Faerest session has looked through the small ones too. The laptop has been asked to fetch the conversations. Faerest may now use 90 GB on the big disk, up from 73 GB.

Later the same evening, 22:01 UTC, Greg changed 4 on the Faerest board: "No, leave them where they are", and "Tell the Overseer I've changed my mind and to keep them in the server after all for now". So nothing was copied, and the conversations stay on the server.
