import 'fake-indexeddb/auto';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// findBy* waits 1s by default; a big save under a full parallel run can take longer.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());
