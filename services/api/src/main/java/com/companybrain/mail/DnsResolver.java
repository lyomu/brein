package com.companybrain.mail;

import java.util.Hashtable;
import java.util.List;
import javax.naming.directory.InitialDirContext;
import org.springframework.stereotype.Component;

/** Looks up DNS records. Tests replace it with a stand-in; the real one asks the machine's resolver. */
public interface DnsResolver {
  /** Values of one record type (TXT, CNAME, MX, SRV) at a name, without quotes or trailing dots. Empty when none. */
  List<String> lookup(String name, String type);

  @Component
  class Jndi implements DnsResolver {
    @Override
    public List<String> lookup(String name, String type) {
      var env = new Hashtable<String, String>();
      env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
      env.put("com.sun.jndi.dns.timeout.initial", "3000");
      env.put("com.sun.jndi.dns.timeout.retries", "1");
      var out = new java.util.ArrayList<String>();
      try {
        var ctx = new InitialDirContext(env);
        try {
          var attr = ctx.getAttributes(name, new String[] {type}).get(type);
          if (attr != null) {
            var all = attr.getAll();
            while (all.hasMore()) out.add(clean(String.valueOf(all.next())));
          }
        } finally {
          ctx.close();
        }
      } catch (javax.naming.NamingException e) {
        return List.of();
      }
      return out;
    }

    private static String clean(String v) {
      String s = v.replace("\" \"", "").replace("\"", "").strip();
      return s.endsWith(".") ? s.substring(0, s.length() - 1) : s;
    }
  }
}
