import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Use POST to set the initial password.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in before choosing your password.' }, 401)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400)
  }
  if (typeof body !== 'object' || body === null || !('password' in body) || typeof body.password !== 'string') {
    return jsonResponse({ error: 'Provide a new password.' }, 400)
  }
  if (body.password.length < 12 || body.password.length > 128) {
    return jsonResponse({ error: 'Choose a password between 12 and 128 characters.' }, 400)
  }

  const url = Deno.env.get('SUPABASE_URL')?.trim()
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim()
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim()
  if (!url || !anonKey || !serviceRoleKey) {
    console.error('Supabase URL, anon key, or service role key is missing.')
    return jsonResponse({ error: 'Password setup is not configured. Contact the platform administrator.' }, 500)
  }

  const token = authorization.slice('Bearer '.length)
  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  })
  const { data: authData, error: authError } = await userClient.auth.getUser(token)
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)
  }

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('must_change_password,account_status')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError) {
    console.error('Could not verify first-login password status:', profileError.message)
    return jsonResponse({
      error: 'Could not verify your password setup status.',
      diagnostic: profileError.message,
    }, 500)
  }
  if (!profile || profile.account_status !== 'active') {
    return jsonResponse({ error: 'This account is not active. Contact the platform administrator.' }, 403)
  }
  if (!profile.must_change_password) {
    return jsonResponse({ error: 'Your initial password has already been set.' }, 409)
  }

  const { error: passwordError } = await adminClient.auth.admin.updateUserById(
    authData.user.id,
    { password: body.password },
  )
  if (passwordError) {
    return jsonResponse({ error: `Could not update your password: ${passwordError.message}` }, 400)
  }

  const { error: clearFlagError } = await adminClient
    .from('profiles')
    .update({ must_change_password: false, updated_at: new Date().toISOString() })
    .eq('id', authData.user.id)
    .eq('must_change_password', true)
  if (clearFlagError) {
    console.error('Password changed, but first-login status could not be cleared:', clearFlagError.message)
    return jsonResponse({ error: 'Your password changed, but setup could not be completed. Contact the platform administrator.' }, 500)
  }

  return jsonResponse({ success: true })
})
