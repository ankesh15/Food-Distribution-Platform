import { createTheme, responsiveFontSizes } from '@mui/material/styles';

export const tokens = {
  forest: '#123c2f', emerald: '#047857', mint: '#e7f4ec', canvas: '#f5f7f4', ink: '#192d25',
  muted: '#52645b', border: '#dce5dc', amber: '#9a5900', red: '#b42318'
};
const base = createTheme({
  palette: {
    primary: { main: tokens.emerald, dark: tokens.forest, contrastText: '#fff' },
    secondary: { main: tokens.amber }, error: { main: tokens.red }, success: { main: tokens.emerald },
    warning: { main: tokens.amber }, background: { default: tokens.canvas, paper: '#fff' },
    text: { primary: tokens.ink, secondary: tokens.muted }, divider: tokens.border
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
    h1: { fontSize: '3.2rem', fontWeight: 800, letterSpacing: '-.045em', lineHeight: 1.12 },
    h2: { fontSize: '2.1rem', fontWeight: 800, letterSpacing: '-.035em', lineHeight: 1.2 },
    h3: { fontSize: '1.5rem', fontWeight: 750, letterSpacing: '-.025em' },
    h4: { fontSize: '1.6rem', fontWeight: 750, letterSpacing: '-.025em' },
    h5: { fontSize: '1.2rem', fontWeight: 700 },
    h6: { fontSize: '1rem', fontWeight: 700 },
    body1: { fontSize: '.95rem', lineHeight: 1.7 },
    body2: { fontSize: '.875rem', lineHeight: 1.65 },
    button: { textTransform: 'none', fontWeight: 700 }
  },
  shape: { borderRadius: 12 },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 44, borderRadius: 10, paddingInline: 18 } } },
    MuiIconButton: { styleOverrides: { root: { minWidth: 44, minHeight: 44 } } },
    MuiCard: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: `1px solid ${tokens.border}`, borderRadius: 18 } } },
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 10, background: '#fff' } } },
    MuiFormHelperText: { styleOverrides: { root: { '&.Mui-disabled': { color: tokens.muted } } } },
    MuiTableCell: { styleOverrides: { head: { fontWeight: 750, background: '#f1f5f0', whiteSpace: 'nowrap' },
      root: { padding: '16px', borderColor: tokens.border } } },
    MuiTableContainer: { styleOverrides: { root: { overflowX: 'auto', maxWidth: '100%' } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 18, margin: 16, width: 'calc(100% - 32px)' } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 650 } } },
    MuiTab: { styleOverrides: { root: { minHeight: 48, textTransform: 'none', fontWeight: 700 } } },
    MuiAlert: { styleOverrides: { root: { borderRadius: 12, alignItems: 'center', '& .MuiAlert-message a': { textDecoration: 'underline' } } } },
    MuiTooltip: { defaultProps: { arrow: true } },
    MuiCssBaseline: { styleOverrides: {
      body: { WebkitFontSmoothing: 'antialiased' }, a: { color: tokens.emerald },
      '::selection': { background: '#bae3c9', color: tokens.forest },
      ':focus-visible': { outline: `3px solid ${tokens.emerald}`, outlineOffset: 3 }
    } }
  }
});
export const theme = responsiveFontSizes(base);
