import { MenuItem, TextField } from '@mui/material';

export function readable(value) {
  return value.replaceAll('-', ' ').replace(/^./, letter => letter.toUpperCase());
}

export function Choices({ options, ...props }) {
  return <TextField select fullWidth {...props}>
    {options.map(option => <MenuItem key={option} value={option}>{readable(option)}</MenuItem>)}
  </TextField>;
}
