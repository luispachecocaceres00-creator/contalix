import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const id = typeof body?.id === 'string' ? body.id.trim() : null;
    const fdcId = typeof body?.fdcId === 'number' ? body.fdcId : null;

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    if (id) {
      const { data } = await supabase
        .from('foods')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (data) {
        return new Response(JSON.stringify(data), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    if (fdcId && fdcId > 0) {
      const { data } = await supabase
        .from('foods')
        .select('*')
        .eq('fdc_id', fdcId)
        .limit(1)
        .maybeSingle();

      if (data) {
        return new Response(JSON.stringify(data), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const usdaApiKey = Deno.env.get('USDA_API_KEY');
      if (usdaApiKey) {
        const res = await fetch(
          `https://api.nal.usda.gov/fdc/v1/food/${fdcId}?api_key=${encodeURIComponent(usdaApiKey)}`,
        );
        if (res.ok) {
          const detail = await res.json();
          return new Response(JSON.stringify(detail), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
    }

    return new Response(JSON.stringify({ error: 'Food not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Detail failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    );
  }
});
