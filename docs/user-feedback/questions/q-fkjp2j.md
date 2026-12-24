---
id: q-fkjp2j
report: none
status: answered
asked: 2026-12-24
title: The power off and on did not speed the server up. Shall we ask Hetzner?
refs: session fix-readiness-slow · docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md · docs/postmortems/261223a-a-fixed-timeout-over-a-duration-nobody-was-watching-grow.md
---
The server the agents work on became slower on 17 November. It was switched fully off and on this morning, which did not make it faster. Will you ask Hetzner about it? Only you can open a ticket. Tag: slow-server.

A. Ask Hetzner. You open a support ticket in their console; the text is under Details, ready to paste. Costs a few minutes and interrupts nothing. They may move the server, say no, or say nothing is wrong.
B. Leave it. Nothing is broken: the test run that had stopped finishing can finish again, in about 70 minutes. Everything on the server, including deploys, stays slower than it was before November.

Recommendation: A. It is cheap, and it is the only step left that might help.

Details

What we saw. The full test run on the server used to take about 92 minutes. From 17 November every run was cut off at two hours. Part of the cause was ours, and is dealt with: the run was using only 2 of the server's 16 processors, and now uses 8 when the server is quiet. Timed once, it took 69 minutes.

The other part is the server. At 09:38 that morning its system log recorded its clock being disturbed by half a second. From about that hour, small routine jobs that have nothing to do with our tests began using 20 to 60 per cent more processor time, and have done since. We changed nothing on the server at that time.

What we think happened. Hetzner probably moved our server onto a different physical machine, one that is slower or shared with busier neighbours. That is a guess from the clock disturbance; we cannot see it from inside.

What the power off and on did (2026-12-24, 09:55 to 09:56 UTC). The laptop session did it and says you approved it, quoting you: "the restart can be a full power off and on". The same small speed tests before and after: processor clock 2.51 GHz before, 2.2 to 2.3 after; reading from main memory 236 nanoseconds before, 127 to 287 after; the rest mixed, with no clear gain. There was only one set of readings from before, so small differences mean little. The processor model is the same.

Text for the ticket:
Server 164112032 (fsn1-dc14) has had lower CPU performance since 17 November 2026, about 09:38 UTC. The guest kernel then logged "Marking clocksource 'tsc' as unstable", with the TSC 502 ms behind kvm-clock. Since then the same workloads use roughly 20 to 60 per cent more CPU time, with no steal time reported. Was the server migrated to another host at that time? Could you check the host, or move the server to a less loaded one? A full power off and on on 24 December did not change this.

Closed 2026-12-24 by the Overseer. Greg's words, as relayed by the laptop session: "I'm not that fussed about the Hetzner server speed unless you think it's somehow a real problem?" We don't: the full check now finishes in about 69 minutes with 8 workers. So no ticket. Reopen only if the check starts reaching its time limit again.
