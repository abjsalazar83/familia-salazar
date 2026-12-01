export type Member = { id: string; family_id: string; user_id: string; display_name: string };
export type Family = { id: string; name: string; invite_code: string };
export type Expense = {
  id: string; family_id: string; amount_cents: number; description: string; category: string;
  paid_by: string; type: 'pessoal' | 'partilhada'; split_mode: '50/50' | 'personalizada';
  shares: Record<string, number>; date: string; is_deleted: boolean; created_at: string; receipt_path?: string | null;
  confirmed_by?: string | null; confirmed_at?: string | null; extraordinary?: boolean; reason?: string | null;
  review?: 'por_rever' | 'descartada' | null; source?: string | null;
  trip_id?: string | null; subcat?: string | null; event_id?: string | null;
  rejected_by?: string | null; rejected_at?: string | null; reject_reason?: string | null; // v25 (fs-v56): valor rejeitado pelo outro membro, com motivo
};
export type Settlement = {
  id: string; family_id: string; from_member: string; to_member: string; amount_cents: number;
  date: string; method: string | null; confirmed: boolean; confirmed_at: string | null; is_deleted: boolean; created_at: string;
  ref_ym?: string | null; // v24 (fs-v49): mês a que o acerto diz respeito («referente a»)
  confirmed_by?: string | null; // utilizador (auth) que confirmou
  edited_at?: string | null; // v25 (fs-v56)
};
export type Item = { id: string; family_id: string; name: string; quantity: string | null; note: string | null; bought: boolean; created_at: string; created_by?: string; qty?: number | null; unit?: Unit | null; section?: string | null; basic?: boolean; price_cents?: number | null; paid_cents?: number | null; unit_price_cents?: number | null; archived_at?: string | null; expense_id?: string | null };
export type Unit = 'un' | 'kg' | 'g' | 'L' | 'pack';
export type Note = { id: string; kind: 'acerto' | 'fixa' | 'referencia'; title: string; value_text: string | null; period: string | null; sort: number };
// fs-v49: «Restaurantes» e «Compras diversas» voltam (os mesmos nomes do histórico, para as médias compararem com anos de dados).
export const CATS = ['Supermercado', 'Restaurantes', 'Casa', 'Compras diversas', 'Lazer', 'Saúde', 'Meninas & escola', 'Transporte', 'Subscrições', 'Viagem', 'Natal', 'Outros'];
export type HistoryMonth = { id: string; ym: string; total_cents: number; extra_cents: number; cats: Record<string, number>; provisional: boolean; note: string | null };
export type Bill = { id: string; family_id: string; name: string; amount_cents: number | null; period: 'mensal' | 'bimestral' | 'trimestral' | 'anual' | 'variável'; estimate: boolean; payer: string | null; method: string | null; note: string | null; sort: number };
export type Budget = { id: string; family_id: string; category: string; member_id: string | null; limit_cents: number; is_deleted: boolean; created_at: string };
