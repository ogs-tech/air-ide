import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReviewSwitch } from '../../../../../src/renderer/components/workspace/review/ReviewSwitch.js';
import { mockApi, ok, renderWithQuery, type CallSpy } from '../../../test-utils.js';

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockResolvedValue(ok(undefined));
});

describe('ReviewSwitch', () => {
  it('reflects reviewEnabled and toggles it', async () => {
    const user = userEvent.setup();
    renderWithQuery(<ReviewSwitch sessionId="s1" harness="claude" reviewEnabled />);
    const toggle = screen.getByRole('switch', { name: 'Revisar edições' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(call).toHaveBeenCalledWith('session.setReviewEnabled', { sessionId: 's1', enabled: false }));
  });

  it('is off when review is off', () => {
    renderWithQuery(<ReviewSwitch sessionId="s1" harness="cursor" reviewEnabled={false} />);
    expect(screen.getByRole('switch', { name: 'Revisar edições' })).not.toBeChecked();
  });

  it('says review is unavailable when the session has none', () => {
    renderWithQuery(<ReviewSwitch sessionId="s1" harness="claude" reviewEnabled={undefined} />);
    expect(screen.getByTestId('review-unavailable')).toHaveTextContent('Revisão indisponível');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('shows nothing for LM Studio', () => {
    const { container } = renderWithQuery(<ReviewSwitch sessionId="s1" harness="lmstudio" reviewEnabled={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
