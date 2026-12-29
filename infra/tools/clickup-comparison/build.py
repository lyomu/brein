"""Writes docs/clickup-comparison.md and the matching web page from one source.

Change the text here, not in the Markdown file, or the next run overwrites it:
  tracker.py  IDs, statuses and notes in the tracker, and the decisions list
  detail.py   the description of each change, now and later
  design.py   the designs: AI controls, AI actions, navigation, help centre
  build.py    decisions, menu, interface changes, what we have, and the page itself

Run from the repo root (the page goes wherever the first path says; don't commit it):
  python infra/tools/clickup-comparison/build.py <page.html> docs/clickup-comparison.md

Then update the artifact with the page: https://claude.ai/artifact/47b8MF1FHzUB3uWenMp91e
"""
import html, sys, pathlib
sys.dont_write_bytecode = True
out, mdp = map(pathlib.Path, sys.argv[1:3])
e = html.escape
import os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from detail import B,L,A
DEC20='Every company uses one address, such as app.companybrain.app/w/acme, with no subdomain per company and no custom domains. The path names the company, and the server checks membership on every request. Not built yet. It should be done before the first customer, because it changes sign-in and every saved link.'
UIP="Built on 29 December 2026. The menu changes are in the app, on the branch site/landing. The new task form is finished and tested, but kept on the branch site/new-task-chips, so it is not in the app yet."
UIH=("Where","Before","After","Why")
UI=[
("New task form: the choices (not in the app yet)","Project, person, date, priority, type, status and labels were grey words with a faint dotted line under them.","Each one is a bordered chip with a fill, brighter text and a small arrow.","People couldn't tell which words they were meant to choose."),
("New task form: the project","“choose a project” looked like every other empty choice.","It is blue until a project is chosen, then looks like the other chips.","A task can't be created without a project, so it is the choice to make first."),
("New task form: the status","Before a project was chosen, status looked like something you could click.","It is faded until a project is chosen.","Statuses belong to a project, so there is nothing to choose before then."),
("New task form: the wording","Commas and a full stop sat between the choices.","The small words “In”, “for” and “due” stay, and the punctuation is gone.","The chips already separate the choices."),
("Rail names","11px","10px, in the same colours, on a slightly narrower rail.","Closer to ClickUp's and less crowded."),
("Rail icons","Knowledge had a book, and several areas shared one icon.","Knowledge has a document icon. Operations, Workflows, Meetings and Studio have their own.","Each area can be recognised by its icon."),
("Menu layers","Rail, panel and page were one flat surface.","The panel and page are rounded surfaces on a frame.","It is clearer where each part begins."),
("Selected menu item","The icon turned solid and the text got heavier.","A soft background; the icon stays in outline and the text keeps its weight.","Rows no longer seem to jump."),
("Overview panel","Home, Inbox and My tasks only.","Also your projects, channels, direct messages and AI chats, in sections that fold and have an “add” row.","The menu shows your own work, not only a list of areas."),
("Rail footer and bell","Administration could sit out of sight, and there were two notification bells.","Administration is fixed at the foot of the rail, and the only bell is in the top bar.","Both are always in the same place."),
]
from tracker import *
from design import DESIGN,STATUS,STAR,NAV,ACTIONS,ACTSTATUS,HELP,HELPSTATUS
S = [
 ("Image, audio and video generation, and “money saved” figures","The first is far from our purpose. The second is an estimate that looks like a fact."),
 ("GIFs, custom emoji, a Labs programme, upgrade banners and AI credit locks","They add little for our users."),
 ("Agents that act without approval","This would break our rule that every change waits for a person."),
]
H = [
 ("Work","Tasks, subtasks, dependencies, recurring work, sprints, backlog, releases, epics, goals, portfolios, risks, workload, and list, board, table, timeline, calendar and gallery views"),
 ("Knowledge","Wiki with live editing, versions, comments, suggestions, import and export; decisions register"),
 ("Communication","Channels, direct messages, threads, reactions, pins, saved messages, announcements; full email with shared inboxes"),
 ("Calendar","Day to month views, find-a-time, rooms, meeting notes and summaries, automatic focus time"),
 ("AI","Answers with sources, memory, agents with approvals, briefings, Studio, small apps, usage budgets"),
 ("Operations","Requests with response targets, workflow builder, approvals, CRM, quotes, invoices, procurement, finance, assets, leave"),
 ("Administration","Custom roles, single sign-on, SCIM, audit log, data retention, two-step sign-in, billing"),
]
M = [
 ("Layers","The panel is a rounded surface, slightly lighter than the frame","Rail, panel and page share one flat colour, split by thin lines"),
 ("Icons and words","Icons are quieter, so you read the labels first","Same colour and strength, so they compete"),
 ("Selected item","Soft background; the icon stays in outline","The icon turns solid and the text gets heavier, so the row seems to jump"),
 ("Rail labels","Bold and light-coloured","Very small and grey"),
 ("Panel content","Your own channels, messages and spaces, each with an “add” row","Overview shows Home, Inbox and My tasks, then empty space"),
]
P = [
 "Give the frame, panel and page their own tones in light and dark, and drop most divider lines.",
 "Make icons softer than labels, and keep them in outline when selected.",
 "Make the rail names smaller, like ClickUp's, and keep their colours. Knowledge gets a document icon.",
 "Fill the Overview panel with your projects, channels, direct messages and recent AI chats. Each section collapses and has its own “add” row.",
 "Stop reusing icons. Operations, Workflows and Org chart share one; so do Meetings and Teams, and Drafts and Studio.",
 "Afterwards, let people show, hide and reorder items. This is now “Customise the navigation” in Batch 3.",
]
N = [
 ("The crowded rail.","Theirs has 14 items, “Whiteboards” is cut off, and Labs, Install and Upgrade take up space. Ours has 12, all real work areas."),
 ("Their look.","Keep our warm light theme, sharp icons and own colours, so the product is clearly ours."),
]
Q = [
 ("Start with Batch 1?","Yes. Begin with task trash, assigned comments, and the timer with timesheets. Then build task import."),
 ("Rail or classic sidebar? (d-16)","The rail; it suits a product this broad. The new finish is on the rail only, and the classic sidebar still works. The plan says a user test decides this (p2-14)."),
 ("Let people call the AI inside chat?","Only when someone mentions it, and only for that thread. Today chat is deliberately kept out of what the AI reads."),
 ("Are Anthropic's data terms acceptable? (d-06)","Settle this first. It blocks using AI on real customer data."),
 ("What are the mobile and desktop priorities? (d-13)","Decide before any app work starts."),
]
R = [
 ("Most of the plan is still “In review”.","New features compete with finishing and checking what is already built."),
 ("Our integrations have never run against real providers.","Working connections are ClickUp's biggest visible lead. Get Google, Microsoft and Slack working alongside Batch 1."),
]
AH = "CRM with quotes and invoices, finance, procurement, HR, shared mailboxes, a decisions register and self-hosting"
LEAD = "Company Brain already covers most of ClickUp's core. The gaps are in personal productivity, chat extras, AI actions, controls and choice, and a few large products such as whiteboards, calls and mobile apps."
HOW = "Based on 121 ClickUp screenshots compared with our code, database, API and plan, December 2026. Only the menu changes were run and looked at; the rest comes from reading the code. Claims about ClickUp cover only what the screenshots show."
SIZE = "S, M and L are relative sizes, not time estimates."

DEC="AI spending can be limited per person and per agent, as well as for the whole workspace. Personal limits stop AI, managers see their own team's spending, and one setting covers all guests. The design is under AI controls, and nothing is built yet."
DEC11="The person who asked approves first, then the owner of the client, project, page or budget if that's someone else. Every change still waits for a person. The design is under AI actions, and nothing is built yet."
# ---------- markdown
def t(head, rows): return "| "+" | ".join(head)+" |\n|"+"---|"*len(head)+"\n"+"".join("| "+" | ".join(r)+" |\n" for r in rows)+"\n"
m = f"# ClickUp comparison: what to add, and when\n\n{LEAD}\n\n**Recommended order:** Batch 1 together with working Google, Microsoft and Slack connections, then Batch 2, Batch 3 and the larger products. AI permissions by role come before AI actions across the app, and can move ahead of Batch 2 if larger companies are the target.\n\n{HOW}\n\n"
m += "## Decisions needed\n\n"+t(("Decision","Recommendation"),Q)
m += f"**Decided on 29 December 2026:**\n\n- **AI spending (d-12):** {DEC}\n- **Who approves AI actions (d-11):** {DEC11}\n- **Company addresses (d-20):** {DEC20}\n\n"
m += f"## Tracker\n\n{TRINTRO} There are {TOTAL} changes.\n\n"+t(("Status","Changes","Meaning"),COUNT)+"".join(f"### Tracker: {g}\n\n"+t(HEAD,rs) for g,rs in TRACK)+"### Tracker: decisions\n\n"+t(("Decision","Subject","Status"),DECT)
m += "## Before adding much\n\n"+"".join(f"- **{a}** {b}\n" for a,b in R)
m += f"\n## Add now\n\nThese build on what we already have. {SIZE}\n\n"
NF=("What it does","Today","What we'd build","Why, and what to watch"); LF=("What it is","Today","What it takes","Why it waits")
AI_INTRO="ClickUp gives admins a whole section for AI. We cover usage, budgets and agents well, but have little control by role, person or model."
for n,_,rows in B:
    m += f"### {n}\n\n"
    if n.startswith("AI controls"): m += AI_INTRO+"\n\n"+t(("ClickUp screen","Do we have it?","What we have","What is missing"),A)
    for r in rows: m += f"#### {r[0]}\n\n**Size:** {r[1]}\n\n"+"".join(f"- **{k}:** {v}\n" for k,v in zip(NF,r[2:]))+"\n"
    if n.startswith(("AI actions","Help centre")):
        st,blocks=(ACTSTATUS,ACTIONS) if n.startswith("AI") else (HELPSTATUS,HELP)
        m += st+"\n\n"
        for hn,intro,head,rs in blocks:
            m += f"#### {hn}\n\n"+(intro+"\n\n" if intro else "")+(t(head,rs).replace("*","\\*") if head else "".join((f"{k}." if hn.startswith("Worked") else "-")+f" **{a}** "+x.replace(" *"," \\*")+"\n" for k,(a,x) in enumerate(rs,1))+"\n")
    if n.startswith("Batch 3"): m += f"#### {NAV[0]}\n\n{NAV[1]}\n\n"+t(NAV[2],NAV[3])
m += f"### Design for the first four AI controls\n\n{STATUS}\n\n"
for n,intro,head,rows in DESIGN:
    m += f"#### {n}\n\n"+(intro+"\n\n" if intro else "")
    m += t(head,rows).replace(" * |"," \\* |") if head else "".join(f"{i}. **{a}** {b}\n" if n.startswith("What the server") else f"- **{a}** {b}\n" for i,(a,b) in enumerate(rows,1))+"\n"
    if n.startswith("Which features"): m += "\\"+STAR+"\n\n"
m += "## Add later\n\nLarge, or blocked by something else. In suggested order.\n\n"
for i,r in enumerate(L,1): m += f"### {i}. {r[0]}\n\n"+"".join(f"- **{k}:** {v}\n" for k,v in zip(LF,r[1:]))+"\n"
m += "## Skip\n\n"+"".join(f"- **{a}.** {b}\n" for a,b in S)
m += "\n## The menu\n\n**Steps 1 to 5 were built on 29 December 2026.** Administration also moved to the foot of the rail so it is always in reach, and the second notification bell was removed. The table compares ClickUp with the menu as it was before.\n\nOur structure already matches ClickUp's: an icon rail with a panel beside it. The difference is in the finish and in what the panel holds.\n\n"+t(("","ClickUp","Ours before"),M)
m += "### Changes to make\n\nOn the rail layout only:\n\n"+"".join(f"{i}. {x}\n" for i,x in enumerate(P,1))
m += "\n### What not to copy\n\n"+"".join(f"- **{a}** {b}\n" for a,b in N)
m += "\n## Interface changes\n\n"+UIP+"\n\n"+t(UIH,UI)
m += "\n## What we already have\n\n"+t(("Area","Built"),H)
m += f"The screenshots show no built-in ClickUp version of these: {AH}.\n"
mdp.write_text(m, encoding="utf-8", newline="\n")

# ---------- page
def tb(head, rows, cls=""):
    return f'<table class="stack {cls}"><thead><tr>'+"".join(f"<th>{e(h) or 'Part'}</th>" for h in head)+"</tr></thead><tbody>"+"".join("<tr>"+"".join(f"<td>{'<b>'+e(c)+'</b>' if i==0 else e(c)}</td>" for i,c in enumerate(r))+"</tr>" for r in rows)+"</tbody></table>"
ic = lambda n: f'<i class="ms" aria-hidden="true">{n}</i>'
RAIL=[("space_dashboard","Overview"),("task_alt","Work"),("group","People"),("menu_book","Knowledge"),("calendar_month","Calendar"),("forum","Communication"),("mail","Mail"),("account_tree","Operations"),("monitoring","Insights"),("auto_awesome","Company AI"),("smart_toy","AI Workforce"),("admin_panel_settings","Administration")]
def mock(new):
    rail="".join(f'<li class="{"on" if i==0 else ""}">{ic("lan" if new and l=="Operations" else "description" if new and l=="Knowledge" else n)}<span>{l}</span></li>' for i,(n,l) in enumerate(RAIL))
    row=lambda n,l,c="":f'<li class="{c}">{ic(n)}<span>{l}</span></li>'
    p='<ul>'+row("home","Home","on")+row("inbox","Inbox")+row("check_circle","My tasks")+'</ul>'
    if new:
        for h,rs,a in [("Projects",[("deployed_code","Website launch"),("deployed_code","Q1 hiring")],"New project"),("Channels",[("tag","general"),("tag","product")],"Add channel"),("Direct messages",[("person","Amina")],"New message"),("AI chats",[("auto_awesome","Leave policy")],"Ask a question")]:
            p+=f'<h4>{h}{ic("expand_more")}</h4><ul>'+"".join(row(*r) for r in rs)+row("add",a,"add")+'</ul>'
    return f'<div class="mock {"new" if new else "old"}"><ul class="rail">{rail}</ul><div class="panel"><strong>Overview</strong>{p}</div></div>'
names="account_tree,add,admin_panel_settings,auto_awesome,calendar_month,check_circle,deployed_code,description,expand_more,forum,group,home,inbox,lan,mail,menu_book,monitoring,person,smart_toy,space_dashboard,tag,task_alt"
lst=lambda rows,tag="ul":f"<{tag} class='pts'>"+"".join(f"<li><b>{e(a)}</b> {e(b)}</li>" for a,b in rows)+f"</{tag}>"
def item(name,size,keys,vals): return f'<article><h4>{e(name)}'+(f'<span>Size {size}</span>' if size else '')+'</h4><dl>'+"".join(f"<div><dt>{k}</dt><dd>{e(v)}</dd></div>" for k,v in zip(keys,vals))+'</dl></article>'
extra=lambda st,blocks: f'<p class="sub"><span>{e(st)}</span></p>'+"".join(f'<h4 class="dh">{e(hn)}</h4>'+(f'<p class="sub"><span>{e(intro)}</span></p>' if intro else "")+(tb(head,rs,"ds"+str(len(head))) if head else lst(rs,"ol" if hn.startswith("Worked") else "ul")) for hn,intro,head,rs in blocks)
def batch(n,i,rows): return f'<h3 class="bh" id="{i}">{e(n)}</h3>'+(f'<p class="sub"><span>{AI_INTRO}</span></p>'+tb(("ClickUp screen","Do we have it?","What we have","What is missing"),A,"ai") if i=="ai-controls" else "")+"".join(item(r[0],r[1],NF,r[2:]) for r in rows)+(f'<h4 class="dh" id="customise">{e(NAV[0])}</h4><p class="sub"><span>{e(NAV[1])}</span></p>'+tb(NAV[2],NAV[3],"nv") if n.startswith("Batch 3") else "")+(extra(ACTSTATUS,ACTIONS) if i=="ai-actions" else extra(HELPSTATUS,HELP) if i=="help-centre" else "")
design=f'<h3 class="bh" id="ai-design">Design for the first four AI controls</h3><p class="sub"><span>{e(STATUS)}</span></p>'+"".join(f'<h4 class="dh">{e(n)}</h4>'+(f'<p class="sub"><span>{e(intro)}</span></p>' if intro else "")+(tb(head,rows,"ds"+str(len(head))) if head else lst(rows,"ol" if n.startswith("What the server") else "ul"))+(f'<p class="note">{e(STAR)}</p>' if n.startswith("Which features") else "") for n,intro,head,rows in DESIGN)
cols=[(n.split(": ")[0],n.split(": ")[1].capitalize() if ": " in n else "",[r[0] for r in rows]) for n,_,rows in B]
page=f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ClickUp comparison</title>
<meta name="claude:search" content="Feature gap analysis comparing Company Brain with ClickUp. Describes in detail what to add now in three batches, AI controls for admins, what to add later, what to skip, decisions needed, and a before and after mock-up of the navigation menu. A warm off-white report page with tables; also a product roadmap or competitor review.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Sharp:opsz,wght,FILL,GRAD@20..48,400,0..1,0&icon_names={names}&display=block">
<style>
:root{{color-scheme:light dark;--bg:light-dark(#faf9f7,#171717);--card:light-dark(#fff,#1f1f1f);--ink:light-dark(#000,#f5f5f5);--body:light-dark(#374151,#d4d4d4);--mut:light-dark(#5f6672,#a3a3a3);--line:light-dark(#dedcd6,#353535);--blue:light-dark(#2563eb,#4a8cf7);--on:light-dark(#fff,#171717);--deep:light-dark(#ebeae6,#101010);--sel:light-dark(#ebeae6,#2a2a2a)}}
:root[data-theme=light]{{color-scheme:light}}:root[data-theme=dark]{{color-scheme:dark}}
*{{box-sizing:border-box;min-width:0}}html{{scroll-padding-top:64px}}
body{{margin:0;background:var(--bg);color:var(--body);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}}
.band{{padding:clamp(32px,4.5vw,64px) max(5vw,16px)}}.band>*{{max-width:1240px;margin-inline:auto}}
.deep{{background:var(--deep)}}.top{{background:var(--blue);color:var(--on)}}
h1,h2,h3,b,strong{{color:var(--ink)}}h1{{font-size:clamp(32px,5vw,52px);line-height:1.05;letter-spacing:-.03em;margin:0 0 18px;max-width:17em;text-wrap:balance}}
.top h1{{color:inherit}}.top p{{max-width:68ch;margin:0 0 12px}}.top .lead{{font-size:19px;line-height:1.45}}
h2{{font-size:clamp(25px,3vw,34px);line-height:1.12;letter-spacing:-.02em;margin-top:0;margin-bottom:12px;text-wrap:balance}}h3{{font-size:19px;margin-top:36px;margin-bottom:8px}}
.sub{{margin-top:0;margin-bottom:20px}}.sub span{{display:block;max-width:68ch}}
.map{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;margin-top:32px;color:var(--body);font-size:14px;line-height:1.4}}
.map div:last-child{{grid-column:1/-1}}.map div:last-child ul{{grid-template-columns:repeat(auto-fit,minmax(260px,1fr));column-gap:24px}}.map div{{background:var(--card);padding:18px}}.map strong{{display:block;font-size:18px;margin-bottom:10px}}.map ul{{list-style:none;margin:0;padding:0;display:grid;gap:8px}}
nav{{display:flex;gap:24px;overflow-x:auto;padding:0 max(5vw,16px);background:var(--bg);border-bottom:1px solid var(--line)}}
nav a{{flex:none;color:var(--ink);text-decoration:none;font-size:15px;font-weight:500;line-height:48px}}nav a:hover{{color:var(--blue)}}a:focus-visible{{outline:2px solid var(--blue);outline-offset:-2px}}
table{{width:100%;border-collapse:collapse;font-size:15px}}th{{text-align:left;font-weight:500;color:var(--mut);font-size:14px}}th,td{{padding:12px 20px 12px 0;border-bottom:1px solid var(--line);vertical-align:top}}td b{{font-weight:600}}
th:first-child{{width:42%}}.size th:last-child{{width:70px}}.menu th:first-child,.have th:first-child{{width:18%}}
.bh{{font-size:24px;letter-spacing:-.015em;margin-top:56px}}article{{border-top:1px solid var(--line);padding:22px 0 26px}}h4{{margin:0 0 12px;font-size:18px;line-height:1.3;color:var(--ink)}}article h4 span{{margin-left:12px;font-size:14px;font-weight:500;color:var(--blue);white-space:nowrap}}dl{{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 48px}}dt{{font-size:14px;color:var(--mut)}}dd{{margin:2px 0 0;max-width:62ch}}.ai{{margin-bottom:36px}}.ai th:first-child{{width:24%}}.ai th:nth-child(2){{width:14%}}
.tk{{table-layout:fixed}}.tk th:nth-child(1){{width:8%}}.tk th:nth-child(2){{width:36%}}.tk th:nth-child(3){{width:7%}}.tk th:nth-child(4){{width:18%}}.tk3 th:first-child{{width:22%}}.tk3 th:nth-child(2){{width:28%}}.dh{{font-size:19px;margin-top:40px;margin-bottom:8px}}.nv th:first-child{{width:15%}}.nv th:nth-child(4){{width:35%}}.ds2 th:first-child{{width:30%}}.ds3 th:first-child{{width:22%}}.ds3 th:last-child{{width:32%}}
.pts{{padding-left:1.2em;display:grid;gap:12px}}.pts li{{max-width:75ch;padding-left:4px}}.two{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 56px}}
.mocks{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px;margin-bottom:36px}}figure{{margin:0}}figcaption{{margin-bottom:10px;color:var(--ink);font-weight:600}}
.note{{font-size:14px;color:var(--mut)}}
.ms{{font:normal 20px/1 "Material Symbols Sharp";width:20px;height:20px;overflow:hidden;flex:none;font-feature-settings:"liga";white-space:nowrap}}
.mock{{display:flex;height:660px;border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:14px;background:var(--bg)}}.mock ul{{list-style:none;margin:0;padding:0}}
.rail{{width:104px;flex:none;padding:8px 2px!important;display:grid;align-content:space-between}}.rail li{{display:grid;justify-items:center;gap:3px;font-size:13px;line-height:1.2}}
.panel{{flex:1;padding:16px 12px;overflow:hidden}}.panel strong{{display:block;padding:0 10px 10px}}.panel li{{display:flex;align-items:center;gap:12px;height:34px;padding:0 10px;border-radius:6px}}.panel .on{{background:var(--sel);color:var(--ink)}}
.old .rail{{border-right:1px solid var(--line);color:var(--mut)}}.old .rail li{{font-size:11px}}.old .on{{font-weight:600;color:var(--ink)}}.old .on .ms{{font-variation-settings:"FILL" 1}}
.new{{background:var(--deep)}}.new .panel{{background:var(--card);margin:8px 8px 8px 0;border-radius:10px;padding-top:14px}}.new .ms{{color:var(--mut)}}.new .rail li{{font-weight:500;color:var(--mut);font-size:10px}}.new .rail .on{{color:var(--ink)}}.new .rail{{width:80px}}.new .rail .ms,.new .rail .on .ms{{color:var(--ink)}}.new .panel li{{color:var(--ink);height:31px}}.new .panel .add{{color:var(--mut)}}
.panel h4{{display:flex;justify-content:space-between;margin:10px 10px 2px;font-size:13px;font-weight:500;color:var(--mut)}}.panel h4 .ms{{font-size:18px}}
@media(max-width:900px){{.map{{grid-template-columns:repeat(2,minmax(0,1fr))}}}}
@media(max-width:760px){{.mocks,.two,dl{{grid-template-columns:minmax(0,1fr)}}}}
@media(min-width:901px){{nav{{position:sticky;top:0;z-index:1}}}}
@media(max-width:600px){{.map{{grid-template-columns:minmax(0,1fr)}}.stack thead{{display:none}}.stack tr{{display:grid;padding-block:12px;border-bottom:1px solid var(--line)}}.stack td{{display:flow-root;border:0;padding:3px 0 3px 8em}}.stack td::before{{content:attr(data-l);float:left;width:7.5em;margin-left:-8em;color:var(--mut)}}.stack td:first-child{{padding-left:0}}.stack td:first-child::before{{display:none}}}}
</style><script>new MutationObserver(()=>{{for(const c of document.querySelectorAll('.stack td:not([data-l])'))c.dataset.l=c.closest('table').rows[0].cells[c.cellIndex]?.textContent||''}}).observe(document,{{childList:true,subtree:true}})</script></head><body>
<header class="band top"><h1>What to add to Company Brain after studying ClickUp</h1><p class="lead">{e(LEAD)}</p><p>{e(HOW)}</p>
<div class="map">{"".join(f"<div><strong>{a.replace(" for administrators","")}</strong><ul>"+"".join(f"<li>{e(x)}</li>" for x in xs)+"</ul></div>" for a,_,xs in cols)}<div><strong>Later</strong><ul>{"".join(f"<li>{e(a)}</li>" for a,*_ in L)}</ul></div></div></header>
<nav aria-label="Sections"><a href="#decisions">Decisions</a><a href="#tracker">Tracker</a><a href="#batch-1">Batch 1</a><a href="#batch-2">Batch 2</a><a href="#batch-3">Batch 3</a><a href="#help-centre">Help centre</a><a href="#ai-actions">AI actions</a><a href="#ai-controls">AI controls</a><a href="#ai-design">AI design</a><a href="#later">Add later</a><a href="#skip">Skip</a><a href="#menu">The menu</a><a href="#have">What we have</a></nav>
<main><section class="band" id="decisions"><h2>Five decisions are waiting for you</h2>{tb(("Decision","Advice"),Q)}<h3>Decided on 29 December 2026</h3>{lst([("AI spending (d-12):",DEC),("Who approves AI actions (d-11):",DEC11),("Company addresses (d-20):",DEC20)])}<h3>Before adding much</h3>{lst(R)}</section>
<section class="band" id="tracker"><h2>Tracker</h2><p class="sub"><span>{e(TRINTRO)} There are {TOTAL} changes.</span></p>{tb(("Status","Changes","Meaning"),COUNT,"tk3")}{"".join(f"""<h3>{e(g)}</h3>"""+tb(HEAD,rs,"tk") for g,rs in TRACK)}<h3>Decisions</h3>{tb(("Decision","Subject","Status"),DECT,"tk3")}</section>
<section class="band deep" id="now"><h2>Add now: these build on what we already have</h2><p class="sub">{SIZE}</p>{"".join(batch(n,i,r) for n,i,r in B)}{design}</section>
<section class="band" id="later"><h2>Add later: large, or blocked by something else</h2><p class="sub">In the order I'd take them.</p>{"".join(item(f"{i}. {r[0]}","",LF,r[1:]) for i,r in enumerate(L,1))}<h3 id="skip">Skip</h3>{lst([(a+".",b) for a,b in S])}</section>
<section class="band deep" id="menu"><h2>The menu needs a better finish, not a new structure</h2><p class="sub"><span>We already have an icon rail with a panel beside it. ClickUp's feels crisper because of its layers, its quieter icons, and a panel filled with your own things. Steps 1 to 5 below were built on 29 December 2026. Administration also moved to the foot of the rail so it is always in reach, and the second notification bell was removed.</span></p>
<div class="mocks"><figure><figcaption>Before</figcaption>{mock(0)}</figure><figure><figcaption>After</figcaption>{mock(1)}</figure></div><p class="note">Simplified drawings. Project, channel and people names are examples.</p>
{tb(("","ClickUp","Ours before"),M,"menu")}<div class="two"><div><h3>Changes to make, on the rail layout only</h3><ol class="pts">{"".join(f"<li>{e(x)}</li>" for x in P)}</ol></div><div><h3>What not to copy</h3>{lst(N)}</div></div></section><section class="band" id="changes"><h2>Interface changes: what changed and why</h2><p class="sub"><span>{e(UIP)}</span></p>{tb(UIH,UI,"ui")}</section>
<section class="band" id="have"><h2>What we already have</h2>{tb(("Area","Built"),H,"have")}<h3>Where we look stronger</h3><p class="sub"><span>The screenshots show no built-in ClickUp version of these: {AH}.</span></p></section></main></body></html>'''
out.write_text(page, encoding="utf-8")
