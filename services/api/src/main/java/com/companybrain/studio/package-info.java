/**
 * The writing and creation studio (ADR 0031): drafts of documents, emails, agendas and so on, and
 * two structured artifacts (a slide deck and a task tracker), made by a model from a prompt and,
 * if asked, from company knowledge the person may read. Drafts are private to their maker and
 * versioned; a tracker becomes real tasks only through the normal task checks.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Studio")
package com.companybrain.studio;
