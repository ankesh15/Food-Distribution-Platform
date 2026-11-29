import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Accordion, AccordionDetails, AccordionSummary, Box, Button, Container, Grid, Paper, Stack, Typography } from '@mui/material';
import { ArrowRight, ChevronDown, HeartHandshake, PackageCheck, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const roles = [
  ['donor', 'Make surplus count', 'List food with clear handling details, choose a pickup window, and follow its journey.', PackageCheck],
  ['recipient', 'Bring food to your community', 'Find food that fits your storage, dietary needs and capacity. Collect it or request a volunteer.', HeartHandshake],
  ['volunteer', 'Connect the last mile', 'Choose tasks that fit your schedule, verify handovers and keep participants informed.', Truck]
];
const questions = [
  ['Who can join?', 'Individuals, food businesses, NGOs, shelters and community organizations can use FoodShare. Delivery volunteers complete an identity review before accepting tasks.'],
  ['How is food safety handled?', 'Donors declare preparation, storage, allergens and a safe consumption deadline. Recipients check the food before accepting it. FoodShare checks eligibility and supports complaints and investigations.'],
  ['Can I collect food myself?', 'Yes. A recipient can directly collect claimed food during its pickup window. Volunteer delivery is an optional alternative where volunteers are available.'],
  ['Who sees my location?', 'Public listings show an approximate area. Exact handover addresses are restricted to authorized participants. Volunteers choose whether to share their device location during an active delivery.']
];
export default function Home() {
  const { getPublicStats } = useAuth();
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let current = true;
    getPublicStats().then(value => { if (current) setStats(value); }).catch(() => {});
    return () => { current = false; };
  }, [getPublicStats]);
  return <Box>
    <Container maxWidth="lg" sx={{ py: { xs: 6, md: 10 } }}>
      <Grid container spacing={5} alignItems="center">
        <Grid size={{ xs: 12, md: 7 }}>
          <Typography variant="overline" sx={{ color: 'primary.main', letterSpacing: 2, fontWeight: 750 }}>Food belongs in the community</Typography>
          <Typography component="h1" variant="h1" sx={{ mt: 2, maxWidth: 650 }}>Good food. A clear path.</Typography>
          <Typography sx={{ mt: 3, maxWidth: 560, fontSize: { xs: '1rem', md: '1.15rem' }, color: 'text.secondary' }}>
            Connect surplus food with people who can use it. Coordinate safe collection and volunteer delivery, from one neighborhood to the next.
          </Typography>
          <Stack direction="row" gap={1.5} useFlexGap flexWrap="wrap" sx={{ mt: 4 }}>
            <Button component={Link} to="/register?role=donor" variant="contained" size="large" endIcon={<ArrowRight size={18} />}>Share food</Button>
            <Button component={Link} to="/donations" variant="outlined" size="large">Find available food</Button>
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Paper sx={{ bgcolor: '#123c2f', color: '#fff', borderRadius: 6, p: { xs: 3, sm: 4 } }}>
            <Typography variant="h5" component="h2" sx={{ color: '#fff', mb: 3 }}>A handover you can follow</Typography>
            {[
              ['Share the details', 'Food, handling requirements and a collection window.'],
              ['Find the right fit', 'Receiving needs and time to collect matter.'],
              ['Confirm the handover', 'Direct pickup or an approved delivery volunteer.']
            ].map(([title, description]) => <Box key={title} sx={{ borderTop: '1px solid #47715f', py: 2 }}>
              <Typography fontWeight={750} sx={{ color: '#fff' }}>{title}</Typography>
              <Typography variant="body2" sx={{ color: '#c9e2d3', mt: 0.5 }}>{description}</Typography>
            </Box>)}
          </Paper>
        </Grid>
      </Grid>
      <Box sx={{ borderTop: 1, borderBottom: 1, borderColor: 'divider', py: 3, mt: 7 }}>
        <Grid container spacing={3}>
          {[['Active donor accounts', stats?.totalDonors], ['Active recipient accounts', stats?.totalRecipients],
            ['Food listings created', stats?.totalDonations], ['Donations completed', stats?.completedDonations]].map(([label, number]) =>
            <Grid key={label} size={{ xs: 6, md: 3 }}><Typography variant="h3">{number == null ? '—' : number.toLocaleString()}</Typography>
              <Typography variant="body2" color="text.secondary">{label}</Typography></Grid>)}
        </Grid>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>Platform records. Unavailable totals appear as a dash.</Typography>
      </Box>
    </Container>
    <Box component="section" id="features" tabIndex={-1} aria-label="Sharing food, step by step" sx={{ py: 7, bgcolor: '#edf3eb' }}>
      <Container maxWidth="lg">
        <Typography component="h2" variant="h2" sx={{ mb: 1 }}>A place for every part of the journey</Typography>
        <Typography color="text.secondary" sx={{ mb: 4 }}>Food waste and unmet need can exist in the same community. Clear information and reliable handovers help close that gap.</Typography>
        <Grid container spacing={3}>{roles.map(([role, title, description, Icon]) =>
          <Grid key={role} size={{ xs: 12, md: 4 }}><Paper sx={{ height: '100%', p: 3, borderRadius: 4, border: 1, borderColor: 'divider' }}>
            <Icon size={28} color="#047857" aria-hidden="true" />
            <Typography component="h3" variant="h5" sx={{ my: 2 }}>{title}</Typography>
            <Typography color="text.secondary">{description}</Typography>
            <Button component={Link} to={`/register?role=${role}`} sx={{ mt: 2, ml: -2 }}>Join as a {role}</Button>
          </Paper></Grid>)}</Grid>
      </Container>
    </Box>
    <Container maxWidth="md" sx={{ py: 7 }}>
      <Typography component="h2" variant="h2" sx={{ mb: 3 }}>Before your first handover</Typography>
      {questions.map(([title, answer]) => <Accordion key={title} disableGutters sx={{ borderBottom: 1, borderColor: 'divider', borderRadius: '0 !important' }}>
        <AccordionSummary expandIcon={<ChevronDown size={20} />}><Typography fontWeight={700}>{title}</Typography></AccordionSummary>
        <AccordionDetails><Typography color="text.secondary">{answer}</Typography></AccordionDetails>
      </Accordion>)}
    </Container>
  </Box>;
}
