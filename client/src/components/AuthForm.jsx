import { Box, Card, CardContent, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';

export function AuthForm({ title, onSubmit, children }) {
  return <Box sx={{ width: '100%', maxWidth: 500, mx: 'auto', px: 2, py: { xs: 4, md: 8 } }}>
    <Card variant="outlined">
      <CardContent component="form" onSubmit={onSubmit} sx={{ p: { xs: 2.5, sm: 4 } }}>
        <Stack spacing={2.5}>
          <Typography component="h1" variant="h4">{title}</Typography>
          {children}
        </Stack>
      </CardContent>
    </Card>
  </Box>;
}

export function PasswordField({ visible, onToggle, ...props }) {
  return <TextField label="Password" required type={visible ? 'text' : 'password'} {...props}
    slotProps={{ input: { endAdornment: <InputAdornment position="end">
      <IconButton type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={onToggle} edge="end">
        {visible ? <VisibilityOff /> : <Visibility />}
      </IconButton>
    </InputAdornment> } }} />;
}
