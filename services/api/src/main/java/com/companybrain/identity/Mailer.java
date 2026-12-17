package com.companybrain.identity;

import com.companybrain.shared.CbProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/** Plain-text transactional mail. Locally it lands in Mailpit (http://localhost:8025). */
@Component
public class Mailer {
  private static final Logger log = LoggerFactory.getLogger(Mailer.class);
  private final JavaMailSender sender;
  private final CbProperties props;

  Mailer(JavaMailSender sender, CbProperties props) {
    this.sender = sender;
    this.props = props;
  }

  /** Returns false if the mail could not be handed to the SMTP server; callers decide what to show. */
  public boolean send(String to, String subject, String body) {
    var message = new SimpleMailMessage();
    message.setFrom(props.mailFrom());
    message.setTo(to);
    message.setSubject(subject);
    message.setText(body);
    try {
      sender.send(message);
      return true;
    } catch (MailException e) {
      log.warn("Could not send mail '{}': {}", subject, e.getMessage());
      return false;
    }
  }
}
