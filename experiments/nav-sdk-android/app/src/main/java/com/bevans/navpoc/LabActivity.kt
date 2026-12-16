package com.bevans.navpoc

import android.Manifest
import androidx.activity.ComponentActivity
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import com.mapbox.api.directions.v5.models.RouteOptions
import com.mapbox.common.location.Location
import com.mapbox.geojson.Point
import com.mapbox.navigation.base.extensions.applyDefaultNavigationOptions
import com.mapbox.navigation.base.options.NavigationOptions
import com.mapbox.navigation.base.route.NavigationRoute
import com.mapbox.navigation.base.route.NavigationRouterCallback
import com.mapbox.navigation.base.route.RouterFailure
import com.mapbox.navigation.base.trip.model.RouteProgress
import com.mapbox.navigation.core.MapboxNavigation
import com.mapbox.navigation.core.lifecycle.MapboxNavigationApp
import com.mapbox.navigation.core.trip.session.LocationMatcherResult
import com.mapbox.navigation.core.trip.session.LocationObserver
import com.mapbox.navigation.core.trip.session.RouteProgressObserver

/** Standalone lab, no BeVans API, no operational writes or automatic trip starts. */
class LabActivity : ComponentActivity() {
    private val contrato = ContratoOperacional()
    private var nav: MapboxNavigation? = null
    private var ticket: ContratoOperacional.Ticket? = null
    private var raw: Long = 0
    private var matched: Long = 0
    private lateinit var status: TextView
    private lateinit var origem: EditText
    private lateinit var destino: EditText
    private val locationObserver = object : LocationObserver {
        override fun onNewRawLocation(rawLocation: Location) { raw++ }
        override fun onNewLocationMatcherResult(locationMatcherResult: LocationMatcherResult) { matched++ }
    }
    private val progressObserver = object : RouteProgressObserver {
        override fun onRouteProgressChanged(routeProgress: RouteProgress) {
            val t = ticket ?: return
            val estado = routeProgress.currentState.name
            if (!contrato.progresso(t, estado, routeProgress.stale)) {
                status.text = "Sem orientação confirmada: " + estado
                if (estado == "COMPLETE") status.text = "Chegada sugerida: " + contrato.chegada(t) + ". Nenhuma parada concluída."
                return
            }
            val instrucao = routeProgress.currentLegProgress?.upcomingStep?.maneuver()?.instruction()
            status.text = "TRACKING | distância: " + routeProgress.distanceRemaining + " m | duração: " +
                routeProgress.durationRemaining + " s\n" + (instrucao ?: "Sem instrução") +
                "\nFixes brutos: " + raw + " | matched: " + matched
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        origem = EditText(this).apply { hint = "Origem sintética: longitude,latitude" }
        destino = EditText(this).apply { hint = "Destino sintético: longitude,latitude" }
        status = TextView(this).apply { text = "Laboratório. Não usar durante condução. Uma solicitação por sessão." }
        root.addView(origem); root.addView(destino)
        root.addView(Button(this).apply { text = "Iniciar ensaio controlado"; setOnClickListener { iniciar() } })
        root.addView(Button(this).apply { text = "Parar"; setOnClickListener { parar() } })
        root.addView(status)
        setContentView(root)
    }
    private fun ponto(texto: String): Point? {
        val partes = texto.split(",").map { it.trim().toDoubleOrNull() }
        if (partes.size != 2) return null
        val lon = partes[0] ?: return null
        val lat = partes[1] ?: return null
        return if (lon.isFinite() && lat.isFinite() && lon in -180.0..180.0 && lat in -90.0..90.0) Point.fromLngLat(lon, lat) else null
    }
    private fun iniciar() {
        if (nav != null) return
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
            status.text = "Conceda localização precisa e inicie novamente."
            return
        }
        if (getString(R.string.mapbox_access_token).isBlank()) { status.text = "Token público de laboratório ausente."; return }
        val a = ponto(origem.text.toString()) ?: return
        val b = ponto(destino.text.toString()) ?: return
        if (a == b) return
        check(contrato.snapshot(1, listOf("LAB-A", "LAB-B")))
        val t = contrato.solicitar() ?: return
        ticket = t
        raw = 0; matched = 0
        if (!MapboxNavigationApp.isSetup()) {
            MapboxNavigationApp.setup { NavigationOptions.Builder(applicationContext).build() }
        }
        MapboxNavigationApp.attach(this)
        val n = MapboxNavigationApp.current()
        if (n == null) {
            MapboxNavigationApp.detach(this)
            contrato.cancelar(); ticket = null
            status.text = "Inicialização pendente. Tente novamente."
            return
        }
        nav = n
        n.registerLocationObserver(locationObserver)
        n.registerRouteProgressObserver(progressObserver)
        // SDK rerouting remains enabled by default. Only one official stop is sent.
        val options = RouteOptions.builder().applyDefaultNavigationOptions().coordinatesList(listOf(a, b)).build()
        status.text = "Aguardando rota e fixes coerentes."
        n.requestRoutes(options, object : NavigationRouterCallback {
            override fun onRoutesReady(routes: List<NavigationRoute>, routerOrigin: String) {
                if (nav !== n || !contrato.vigente(t) || routes.isEmpty()) return
                if (!contrato.aceitar(t)) return
                n.setNavigationRoutes(listOf(routes.first()))
                n.startTripSession()
            }
            override fun onFailure(reasons: List<RouterFailure>, routeOptions: RouteOptions) {
                if (contrato.vigente(t)) { parar(); status.text = "Falha de rota. Ensaio interrompido." }
            }
            override fun onCanceled(routeOptions: RouteOptions, routerOrigin: String) {
                if (contrato.vigente(t)) { parar(); status.text = "Solicitação cancelada." }
            }
        })
    }
    private fun parar() {
        contrato.cancelar(); ticket = null
        val n = nav
        nav = null
        if (n != null) {
            n.unregisterLocationObserver(locationObserver)
            n.unregisterRouteProgressObserver(progressObserver)
            n.stopTripSession()
            n.setNavigationRoutes(emptyList())
            MapboxNavigationApp.detach(this)
        }
        status.text = "Ensaio parado."
    }
    override fun onStop() { parar(); super.onStop() }
}
