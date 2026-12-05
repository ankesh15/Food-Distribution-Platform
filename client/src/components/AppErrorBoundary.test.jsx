import { vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AppErrorBoundary from './AppErrorBoundary';
test('a failed route renders a recoverable screen without exposing error details',()=>{
 const log=vi.spyOn(console,'error').mockImplementation(()=>{});
 function Failed(){throw new Error('PRIVATE-fixture-token');}
 try {render(<AppErrorBoundary><Failed/></AppErrorBoundary>);
  expect(screen.getByRole('heading',{name:'This page could not load'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Reload FoodShare'})).toBeInTheDocument();
  expect(screen.queryByText(/PRIVATE/)).not.toBeInTheDocument();
 }finally{log.mockRestore();}
});
test('normal route content remains unchanged',()=>{render(<AppErrorBoundary><h1>Working route</h1></AppErrorBoundary>);expect(screen.getByRole('heading')).toHaveTextContent('Working route');});
