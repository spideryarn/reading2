---
id: q-v24m4h
report: none
status: answered
acted: spya-y2udxx
asked: 2026-12-24
title: With Chat open, the "?" beside a paragraph does nothing. Where should it ask?
refs: src/web/reader/Reader.tsx § overlay and helpAboutBlock · tests/question-press-answer-does-not-loop.test.tsx
---
The "?" button beside a paragraph asks the AI to help with that paragraph. While Chat is open beside the article, pressing it does nothing you can see. Where should the question go?

A. Ask it inside Chat. The question and its answer appear in the open Chat panel, as a new conversation. Cost: more work than B, and the conversation you had on screen gives way to the new one (it stays in Chat's list).
B. Leave Chat and open the small floating window, as "?" does everywhere else. Cost: less work, but Chat closes under you, and with it whatever you were reading there.

Recommendation: A.

Details

What a reader sees today. With Chat open, you press "?" and no window opens and no question is sent. The conversation that was open in Chat also drops out of the page's address. Nothing says why. I saw this in an automated test that runs the real app, not yet in a browser.

Why it matters now. The first time you open one of your articles, on a window wide enough for a side panel, Spideryarn opens Chat with the guide's greeting. So a new reader can press "?" on their first paragraph and get nothing.

It may also cost something later. From reading the code, not from seeing it happen: the press is remembered but hidden, so the question may be sent, and paid for, when the reader later leaves Chat for another mode. Whichever you choose, the fix should stop that.

Why it happens. The answer to "?" is drawn in the floating window, and that window is turned off while Chat is open, because the panel already shows a conversation. The "?" button was never told about that.

Learn is probably the same: the window is turned off there too, though I have not tried it. With A, a press in Learn would switch the panel to Chat, which is what the "Ask in chat" buttons already do from Learn. With B it would leave Learn. The chat button beside the "?" looks to have the same fault when the paragraph has no conversation yet, and would get the same fix.

Why A. The reader is already looking at the place where answers appear, and a new reader keeps the guide one press away. B is simpler, but closing a panel nobody asked to close is its own surprise.

What would decide it: whether you would rather "?" always looks the same (B), or always answers where you are already looking (A).

Greg, 2026-12-27 (`spya-y2udxx`):

> A

The question is asked inside Chat, as a new conversation. Being built.
