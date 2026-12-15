import { themedStyles } from '../styles/themedStyles';
import { useThemeRevision } from '../hooks/useThemeRevision';

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import type {
  EnderecoEncontrado,
  ProximidadeBusca,
} from '../services/enderecoSearch';
import {
  localizarNumero,
  pesquisarEnderecos,
} from '../services/enderecoSearch';

import { theme } from '../styles/theme';
import { AsyncState } from './AsyncState';

type Props = {
  onSelecionar: (endereco: EnderecoEncontrado | null) => void;
  placeholder?: string;
  proximidade?: ProximidadeBusca;
};

export default function EnderecoSearchInput({
  onSelecionar,
  placeholder = 'Rua, número, bairro, cidade ou estabelecimento',
  proximidade,
}: Props) {
    useThemeRevision();
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] =
    useState<EnderecoEncontrado[]>([]);
  const [base, setBase] =
    useState<EnderecoEncontrado | null>(null);

  const [numero, setNumero] = useState('');
  const [numeroLocalizado, setNumeroLocalizado] = useState(false);

  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState('');
  const [semResultados, setSemResultados] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const pesquisa = useRef<AbortController | null>(null);
  useEffect(() => {
    if (base) return;

    const termo = texto.trim();

    if (termo.length < 3) {
      setResultados([]);
      setBuscando(false);
      return;
    }

    const controller = new AbortController();
    pesquisa.current = controller;

    const timer = setTimeout(async () => {
      setBuscando(true);
      setErro('');
      setSemResultados(false);

      try {
        const itens = await pesquisarEnderecos(
          termo,
          controller.signal,
          proximidade
        );

        if (!controller.signal.aborted) {
          setResultados(itens);

          setSemResultados(itens.length === 0);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setErro(
            e instanceof Error
              ? e.message
              : 'Erro ao pesquisar endereço.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setBuscando(false);
        }
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [texto, base, tentativa, proximidade?.latitude, proximidade?.longitude]);

  function alterarTexto(valor: string) {
    pesquisa.current?.abort();
    setBuscando(false);
    setSemResultados(false);

    setTexto(valor);
    setBase(null);
    setNumero('');
    setNumeroLocalizado(false);
    setResultados([]);
    setErro('');

    onSelecionar(null);
  }

  function selecionarResultado(item: EnderecoEncontrado) {
    pesquisa.current?.abort();
    setBuscando(false);
    setSemResultados(false);

    setBase(item);
    setTexto(item.nome);
    setResultados([]);
    setErro('');

    // O picker recebe também resultados aproximados para centralizar o mapa.
    // Apenas o picker decide quando o ponto pode ser salvo.
    setNumero(item.numero);
    setNumeroLocalizado(false);
    onSelecionar(item);
  }

  const podeBuscarNumero = base?.tipo === 'endereco' && !!base.rua && !!base.cidade;
  async function buscarNumero() {
    if (!podeBuscarNumero || !base || buscando) return;
    pesquisa.current?.abort();
    const controller = new AbortController();
    pesquisa.current = controller;
    setBuscando(true);
    setErro('');
    try {
      const ponto = await localizarNumero(base, numero, controller.signal);
      if (controller.signal.aborted) return;
      setNumeroLocalizado(true);
      onSelecionar(ponto);
    } catch (error) {
      if (!controller.signal.aborted) setErro(error instanceof Error ? error.message : 'Não foi possível localizar o número.');
    } finally {
      if (!controller.signal.aborted) setBuscando(false);
    }
  }

  useEffect(() => () => pesquisa.current?.abort(), []);

  return (
    <View style={styles.container}>
      <View style={styles.campoBusca}>
        <Ionicons
          name="search"
          size={20}
          color={theme.colors.map.textLight}
        />

        <TextInput
          accessibilityLabel="Pesquisar endereço ou estabelecimento"
          style={styles.inputBusca}
          value={texto}
          onChangeText={alterarTexto}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.map.textLight}
          autoCorrect={false}
          returnKeyType="search"
        />

        {buscando && (
          <ActivityIndicator
            accessibilityLabel="Pesquisando endereços"
            color={theme.colors.primary}
            size="small"
          />
        )}

        {!!texto && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Limpar endereço pesquisado"
            hitSlop={12}
            onPress={() => alterarTexto('')}
          >
            <Ionicons
              name="close-circle"
              size={20}
              color={theme.colors.map.textLight}
            />
          </TouchableOpacity>
        )}
      </View>

      {resultados.length > 0 && (
        <ScrollView style={styles.lista} nestedScrollEnabled keyboardShouldPersistTaps="handled" accessibilityLabel="Resultados da busca de endereço">
          {resultados.map((item) => (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={item.nome}
              key={item.id}
              style={styles.resultado}
              onPress={() => selecionarResultado(item)}
            >
              <Ionicons
                name={
                  item.tipo === 'estabelecimento'
                    ? 'business-outline'
                    : 'location-outline'
                }
                size={19}
                color={theme.colors.primary}
              />

              <Text style={styles.resultadoTexto}>
                {item.nome}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {(resultados.length > 0 || base) && (
        <Text style={styles.dica}>
          Dados de <Text accessibilityRole="link" style={styles.link}
            onPress={() => void Linking.openURL('https://www.geoapify.com/').catch(() => {})}>Geoapify</Text>
          {' e © '}<Text accessibilityRole="link" style={styles.link}
            onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {})}>OpenStreetMap</Text>
        </Text>
      )}

      {podeBuscarNumero && (
        <View style={styles.campoBusca}>
          <TextInput accessibilityLabel="Número do imóvel" style={styles.inputBusca} value={numero} maxLength={12}
            placeholder="Número do imóvel" placeholderTextColor={theme.colors.map.textLight} returnKeyType="search"
            onSubmitEditing={() => void buscarNumero()} onChangeText={valor => {
              pesquisa.current?.abort();
              setBuscando(false);
              setErro('');
              setNumero(valor);
              if (numeroLocalizado) {
                setNumeroLocalizado(false);
                onSelecionar(base);
              }
            }} />
          <TouchableOpacity accessibilityRole="button" onPress={() => void buscarNumero()} disabled={!numero.trim() || buscando}>
            <Text style={styles.link}>Localizar número</Text>
          </TouchableOpacity>
        </View>
      )}

      {base && (
        <Text style={styles.dica}>
          {numeroLocalizado ? 'Número localizado. Confira o pin e confirme o ponto.' : 'Resultado aproximado. Confira o pin no mapa.'}
        </Text>
      )}

      {semResultados && !buscando && <AsyncState appearance="map" status="empty" title="Nenhum endereço encontrado" message="Tente informar o nome completo e a cidade ou marque o ponto diretamente no mapa." />}
      {!!erro && <AsyncState appearance="map" title="Confira o endereço" message={erro}
        onRetry={!base && texto.trim().length >= 3 ? () => setTentativa(value => value + 1) : undefined} />}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  link: { color: theme.colors.primary, textDecorationLine: 'underline' },
  container: {
    zIndex: 20,
    backgroundColor: theme.colors.map.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.map.border,
  },

  campoBusca: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.map.input,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.map.border,
  },

  inputBusca: {
    flex: 1,
    paddingVertical: theme.spacing.sm,
    color: theme.colors.map.text,
    fontSize: theme.typography.size.regular,
  },

  lista: {
    marginTop: theme.spacing.sm,
    backgroundColor: theme.colors.map.surface,
    borderWidth: 1,
    borderColor: theme.colors.map.border,
    borderRadius: theme.borderRadius.md,
    maxHeight: 220,
    overflow: 'hidden',
  },

  resultado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.map.border,
  },

  resultadoTexto: {
    color: theme.colors.map.text,
    fontSize: theme.typography.size.small,
    flex: 1,
  },

  erro: {
    color: theme.colors.danger,
    fontSize: theme.typography.size.small,
    marginTop: theme.spacing.sm,
  },

  dica: {
    color: theme.colors.map.textLight,
    fontSize: theme.typography.size.small,
    marginTop: theme.spacing.sm,
  },

  confirmacao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    marginTop: theme.spacing.sm,
  },

  confirmacaoTexto: {
    fontSize: theme.typography.size.small,
    color: theme.colors.map.text,
  },
}));
