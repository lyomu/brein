package com.companybrain.shared;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/** Plain-text transactional mail, optionally with one attachment. Locally it lands in Mailpit (http://localhost:8025). */
@Component
public class Mailer {
  private static final Logger log = LoggerFactory.getLogger(Mailer.class);
  private final JavaMailSender sender;
  private final CbProperties props;

  public Mailer(JavaMailSender sender, CbProperties props) {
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

  /**
   * Plain text with one attachment, such as a calendar invitation ({@code text/calendar}), which mail
   * apps recognise and offer to add to the reader's calendar.
   */
  public boolean send(String to, String subject, String body, String fileName, String contentType, byte[] bytes) {
    try {
      var message = sender.createMimeMessage();
      var helper = new MimeMessageHelper(message, true, "UTF-8");
      helper.setFrom(props.mailFrom());
      helper.setTo(to);
      helper.setSubject(subject);
      helper.setText(body);
      helper.addAttachment(fileName, new org.springframework.core.io.ByteArrayResource(bytes), contentType);
      sender.send(message);
      return true;
    } catch (MailException | jakarta.mail.MessagingException e) {
      log.warn("Could not send mail '{}': {}", subject, e.getMessage());
      return false;
    }
  }
}
