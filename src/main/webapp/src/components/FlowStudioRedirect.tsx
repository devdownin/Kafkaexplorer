// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { FC } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/**
 * `/flow-studio` was this page's address when it held three views. Shared links carried the topic
 * filter in their query, so it follows; `view` named a view and has nothing left to choose.
 */
const FlowStudioRedirect: FC = () => {
  const params = new URLSearchParams(useLocation().search);
  params.delete('view');
  const search = params.toString();
  return <Navigate replace to={{ pathname: '/topography', search: search ? `?${search}` : '' }} />;
};

export default FlowStudioRedirect;
