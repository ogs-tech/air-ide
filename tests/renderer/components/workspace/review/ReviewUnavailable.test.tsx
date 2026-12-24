import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReviewUnavailable } from '../../../../../src/renderer/components/workspace/review/ReviewUnavailable.js';

describe('ReviewUnavailable', () => {
  it('says review is unavailable when the session has none', () => {
    render(<ReviewUnavailable harness="claude" reviewAvailable={false} />);
    expect(screen.getByTestId('review-unavailable')).toHaveTextContent('Revisão indisponível');
  });

  it('shows nothing when the session has review', () => {
    const { container } = render(<ReviewUnavailable harness="cursor" reviewAvailable />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing for LM Studio', () => {
    const { container } = render(<ReviewUnavailable harness="lmstudio" reviewAvailable={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});
