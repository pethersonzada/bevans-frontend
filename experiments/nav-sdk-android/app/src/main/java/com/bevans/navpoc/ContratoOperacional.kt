package com.bevans.navpoc

/** Read-only copy of the official order. No operation mutation API exists here. */
class ContratoOperacional {
    data class Ticket(val revisao: Long, val parada: String, val geracao: Long)
    private var revisao = -1L
    private var paradas = emptyList<String>()
    private var geracao = 0L
    private var ticket: Ticket? = null
    private var rotaAceita = false

    fun snapshot(revisao: Long, paradas: List<String>): Boolean {
        if (revisao < 0 || revisao < this.revisao || paradas.any { it.isBlank() } || paradas.distinct().size != paradas.size) return false
        if (revisao == this.revisao) return paradas == this.paradas
        this.revisao = revisao
        this.paradas = paradas.toList()
        cancelar()
        return true
    }
    fun solicitar(): Ticket? {
        val proxima = paradas.firstOrNull() ?: return null
        cancelar()
        return Ticket(revisao, proxima, geracao).also { ticket = it }
    }
    fun vigente(t: Ticket): Boolean = t == ticket && t.revisao == revisao && t.parada == paradas.firstOrNull()
    fun aceitar(t: Ticket): Boolean {
        if (!vigente(t)) return false
        rotaAceita = true
        return true
    }
    fun progresso(t: Ticket, estado: String, stale: Boolean): Boolean = vigente(t) && rotaAceita && !stale && estado == "TRACKING"
    fun chegada(t: Ticket): String? = if (vigente(t) && rotaAceita) t.parada else null
    fun cancelar() { geracao++; ticket = null; rotaAceita = false }
    fun ordem(): List<String> = paradas.toList()
}
