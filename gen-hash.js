const bcrypt = require('bcryptjs');

bcrypt.hash('Admin@2026', 10).then(hash => {
  console.log('');
  console.log('Your hash:');
  console.log(hash);
  console.log('');
  console.log('Run this SQL in Supabase:');
  console.log('');
  console.log(`UPDATE users SET email = 'communications@victoriachamber.ca', password_hash = '${hash}', module = 'ADMIN,WORKFLOW_AUTOMATION,USE_CASE_PRIORTIZATION' WHERE id = 1;`);
  console.log('');
});
