from detail import B, L
BU,RE,NS,PR,LA="Built","Ready, not in the app","Agreed, not started","Proposed","Later"
TRINTRO="One line for every change in this document. Last updated 29 December 2026. When work starts or finishes, change the status here first."
LEGEND=[
 (BU,"In the app, on the branch site/landing. Not pushed or released."),
 (RE,"Built and tested, but kept on its own branch until you want it."),
 ("In progress","Being built now."),
 (NS,"You asked for it or decided it. Work hasn't begun."),
 (PR,"I recommend it. You haven't agreed to it yet."),
 (LA,"Large, or blocked by something else."),
]
HEAD=("ID","Change","Size","Status","Notes")
# waits, in the same order as the items in detail.py; None = the default for the group
W={
"Batch 1":("B1",PR,["Start with CSV; the other tools follow","",(BU,"Built 2026-12-29; not yet tested. Kept 30 days, then removed with its files"),(BU,"Built 2026-12-29 (migration V89); not yet tested. Anyone who can comment assigns; the person, the author or a project owner resolves. Open ones wait in the Inbox"),"","Build before browser push","Custom status and quiet hours (B1-6)"]),
"Batch 2":("B2",PR,["","","","","","Your choice: several assignees, or one owner plus helpers","Protection from spam and harmful files","","The timer (B1-2) would make workload more reliable"]),
"Batch 3":("B3",PR,["AI permissions by role (AC-1)","A check of each provider's data terms, like d-06","","","A trust check of each listed server",(BU,"Built on 29 December 2026 (ADR 0053) against a stand-in provider only. It hasn't run against the real Google or Microsoft, whose apps are still to be registered; the buttons stay hidden until they are. Not yet tested"),(BU,"First stage built 2026-12-29 (migration V90): show, hide and reorder, More, reset, saved to the account per company. Not yet tested. Home links, panel sections, icons only, theme pictures and accent colours wait for a go-ahead"),"Pairs well with B3-7"]),
"Help centre":("HC",NS,[("In progress","Started 2026-12-29: pages, search and the first guide (Connect a mailbox) built, not yet tested. The other guides wait for approval. A real support address before it goes live"),("In progress","Started 2026-12-29: the screenshot script is written; its pictures wait for the local API to be rebuilt from this branch"),"The first guides (HC-1)"]),
"AI actions":("AA",NS,[(BU,"Built on 29 December 2026 in four parts: chat messages, email drafts and sends, events; contacts, customer history, draft quotes, Knowledge pages and decisions; client documents from each company's own templates, with draft contracts, response targets and a reply-due clock on client mail (ADR 0055, migration V92); service requests, leave, expense claims, purchase orders and draft customer invoices. A send outside the company is its own card with a confirmation, outside addresses and amounts must come from the person, and the existing approvals still decide requests, leave and money. Not yet tested. Real customer data waits on decision d-06"),(BU,"Built on 29 December 2026 (ADR 0054, migration V91) with the two existing actions: a card in the assistant and on its own page, the asker then the owner, edit, run once, Undo. Waiting proposals were moved over. Not yet tested"),(BU,"Built on 29 December 2026: an Ask AI panel in the top bar that knows which record is open (projects, tasks, customers, contracts, quotes and Knowledge pages) and offers only what this person could do there. The server checks the record again, and a record they can't open reads as not found. Hidden without the AI ability or with actions switched off. Not yet tested")]),
"AI controls":("AC",NS,[(BU,"Built on 29 December 2026 (migration V87). Existing roles keep today's access; only built-in roles' AI abilities can change, never Owner's. Not yet tested"),(BU,"Built on 29 December 2026 with AC-1 and AC-3: limits per person and agent, one 80% warning a month, Team AI usage for managers. Not yet tested"),(BU,"Built on 29 December 2026: 13 switches and the guest switch; the four d-06 features stay off on the server. Not yet tested"),(PR,"A second AI provider (B3-2) and AC-1"),(PR,""),(PR,"AI permissions by role (AC-1)"),(BU,"Built on 29 December 2026. The form also sent the server settings in a shape the API refused, so no mailbox could be connected from it; fixed with this. Not yet tested")]),
}
LW=["First of the later group","AI permissions by role (AC-1)","Connections tested against the real services (PR-1)","Decision d-13","A consent rule that covers guests","A switch for it (AC-3)","Embedding an existing tool is cheaper","Zoom and Meet links cover this for now","Serves fewer people than the items above"]
TRACK=[]
TRACK.append(("Shared address",[
 ("SA-1","One shared address for every company, replacing subdomains (d-20)","L","Built","All six steps built on 29 December 2026: the API, sign-in, the web app, links and callbacks, live chat and support sessions, and removing subdomains. Goes live after SA-3"),
 ("SA-2","Remove the custom domains tool","S","Built","Removed on 29 December 2026 with SA-1's last step; migration V85 drops its empty table"),
 ("SA-3","Block injected scripts, and make risky uploads download","M",NS,"Needed before SA-1 goes live"),
]))
TRACK.append(("Before adding much",[
 ("PR-1","Google, Microsoft and Slack connections working against the real services","L",PR,"Accounts and app registrations with each provider"),
 ("PR-2","Finish and check the plan items still “In review”","L",PR,"Your review of each item"),
]))
seen=set()
for n,_,rows in B:
    k=[x for x in W if n.startswith(x)]; assert len(k)==1,n
    p,st,w=W[k[0]]; assert len(w)==len(rows),(n,len(w),len(rows)); seen.add(k[0])
    TRACK.append((n.replace(" for administrators",""),[(f"{p}-{i}",r[0],r[1],*(x if isinstance(x,tuple) else (st,x))) for i,(r,x) in enumerate(zip(rows,w),1)]))
assert seen==set(W); assert len(LW)==len(L)
TRACK.append(("Interface",[
 ("UI-1","Rail names smaller, in the same colours","S",BU,""),
 ("UI-2","New icons, including a document icon for Knowledge","S",BU,""),
 ("UI-3","Separate surfaces for the menu, panel and page","S",BU,""),
 ("UI-4","Calmer selected items","S",BU,""),
 ("UI-5","Overview panel with projects, channels, messages and AI chats","M",BU,""),
 ("UI-6","Administration at the foot of the rail, and one notification bell","S",BU,""),
 ("UI-7","Clearer choices in the new task form","S",BU,"–"),
]))
TRACK.append(("Later",[(f"LT-{i}",r[0],"",LA,x) for i,(r,x) in enumerate(zip(L,LW),1)]))
TRACK=[(g,[tuple(c or "–" for c in r) for r in rows]) for g,rows in TRACK]
DECT=[
 ("d-20","Company addresses","Decided: one shared address"),
 ("d-12","AI spending limits","Decided: per person and per agent; personal limits stop AI"),
 ("d-11","Who approves AI actions","Decided: the person who asked, then the record's owner"),
 ("d-06","Anthropic's data terms","Open. Blocks AI on real customer data"),
 ("d-13","Mobile and desktop priorities","Open. Blocks LT-4"),
 ("d-16","Rail or classic sidebar","Open. The new menu finish is on the rail only"),
 ("No number","Start with Batch 1","Open. Affects B1-1 to B1-7"),
 ("No number","AI inside chat, only when mentioned","Open. Not in the list above until you agree"),
]
ALL=[r for _,rs in TRACK for r in rs]
COUNT=[(s,str(sum(r[3]==s for r in ALL)),d) for s,d in LEGEND]
TOTAL=len(ALL)
