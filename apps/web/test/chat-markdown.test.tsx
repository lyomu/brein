import { render, screen } from '@testing-library/react';

import { ChatText, plainText, toEditable, toStored } from '@/components/chat/chat-markdown';

const ID = '33333333-3333-4333-8333-333333333333';

describe('chat message formatting', () => {
  it('formats bold, italic, strike, code, links, lists, quotes and code blocks', () => {
    const { container } = render(
      <ChatText body={'*bold* **also** _it_ ~gone~ `x = 1`\n> quoted\n- one\n- two\n1. first\n```\nconst a = 1;\n```\n[plan](https://plan.example) and https://bare.example/x.'} />,
    );
    expect(screen.getByText('bold', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('also', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('it', { selector: 'em' })).toBeInTheDocument();
    expect(screen.getByText('gone', { selector: 's' })).toBeInTheDocument();
    expect(screen.getByText('x = 1', { selector: 'code' })).toBeInTheDocument();
    expect(container.querySelector('blockquote')).toHaveTextContent('quoted');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelector('ol li')).toHaveTextContent('first');
    expect(container.querySelector('pre')).toHaveTextContent('const a = 1;');
    expect(screen.getByRole('link', { name: 'plan' })).toHaveAttribute('href', 'https://plan.example');
    expect(screen.getByRole('link', { name: 'https://bare.example/x' })).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('never turns text into markup or script', () => {
    const { container } = render(<ChatText body={'<script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) <b>bold?</b>'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container).toHaveTextContent('<script>alert(1)</script>');
    expect(container).toHaveTextContent('[click](javascript:alert(1))');
  });

  it('keeps marks inside words and code as they are', () => {
    const { container } = render(<ChatText body={'snake_case_name and 2*3*4 and `*not bold*`'} />);
    expect(container.querySelector('em')).toBeNull();
    expect(container.querySelector('strong')).toBeNull();
    expect(screen.getByText('*not bold*', { selector: 'code' })).toBeInTheDocument();
  });

  it('shows mentions as names, and converts between the composer and the stored text', () => {
    render(<ChatText body={`Hi <@${ID}>`} mentions={[{ id: ID, name: 'Priya Raman' }]} />);
    expect(screen.getByText('@Priya Raman')).toBeInTheDocument();
    expect(plainText(`*Hi* <@${ID}>, see [the plan](https://p.example)`, [{ id: ID, name: 'Priya Raman' }])).toBe('Hi @Priya Raman, see the plan');
    expect(toStored('Hi @Priya Raman and @Priya', [{ id: ID, name: 'Priya Raman' }])).toBe(`Hi <@${ID}> and @Priya`);
    expect(toEditable(`Hi <@${ID}>`, [{ id: ID, name: 'Priya Raman' }])).toBe('Hi @Priya Raman');
  });
});
