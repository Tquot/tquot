import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import type { AgencyBranding } from "@/lib/branding/types";
import { PDFCover } from "../components/PDFCover";
import { PDFHotelBlock } from "../components/PDFHotelBlock";
import { PDFItineraryBlock } from "../components/PDFItineraryBlock";
import { PDFFooter } from "../components/PDFFooter";
import {
  hasAccessibilityInfo,
  PDFAccessibilityBlock,
} from "../components/PDFAccessibilityBlock";
import { RecommendationsBlock } from "../components/RecommendationsBlock";
import type { PremiumPdfFlight, PremiumPdfQuote } from "../premium-types";
import { formatPdfDate } from "../utils/format-date";
import { formatStopsLabel } from "../utils/resolve-flight-details";

interface Props {
  quote: PremiumPdfQuote;
  branding: AgencyBranding;
  variant: "agent" | "client";
}

export function PremiumQuotePDF({ quote, branding, variant }: Props) {
  const styles = createStyles(branding);

  return (
    <Document
      title={`Cotización ${quote.id}`}
      author={branding.agencyLegalName ?? "TQuot"}
    >
      <Page size="A4" style={styles.coverPage}>
        <PDFCover quote={quote} branding={branding} styles={styles} />
      </Page>

      {quote.itinerary ? (
        <Page size="A4" style={styles.page}>
          <PDFItineraryBlock
            itinerary={quote.itinerary}
            branding={branding}
            styles={styles}
          />
          <PDFFooter branding={branding} styles={styles} pageLabel="Itinerario" />
        </Page>
      ) : null}

      {/* Todo seguido: una página por sección dejaba el documento casi vacío */}
      <Page size="A4" style={styles.page}>
        {quote.flights.length > 0 ? (
          <View style={{ marginBottom: 6 }}>
            <Text style={styles.h1}>
              {quote.flights.some((f) => f.mode && f.mode !== "flight") ? "Transporte" : "Vuelos"}
            </Text>
            {quote.flights.map((flight) => (
              <FlightBlockPdf
                key={flight.id}
                flight={flight}
                variant={variant}
                styles={styles}
                branding={branding}
              />
            ))}
          </View>
        ) : null}

        {quote.hotels.length > 0 ? (
          <View style={{ marginBottom: 6 }}>
            <Text style={styles.h1}>Hospedaje</Text>
            {quote.hotels.map((hotel) => (
              <PDFHotelBlock
                key={hotel.id}
                hotel={hotel}
                variant={variant}
                branding={branding}
                styles={styles}
              />
            ))}
          </View>
        ) : null}

        {quote.transfers.length > 0 ? (
          <View style={{ marginBottom: 6 }}>
            <Text style={styles.h1}>Traslados y otros servicios</Text>
            {quote.transfers.map((service) => (
              <View
                key={service.id}
                style={{ marginBottom: 12, padding: 10, border: "1pt solid #e5e7eb", borderRadius: 4 }}
                wrap={false}
              >
                <Text style={styles.h3}>{service.name}</Text>
                {(service.description ?? "").split(". ").filter(Boolean).map((line) => (
                  <Text key={line} style={styles.small}>{line}</Text>
                ))}
                <Text style={{ ...styles.small, marginTop: 4 }}>Incluido en el total</Text>
              </View>
            ))}
          </View>
        ) : null}

        {quote.experiences.length > 0 || (quote.places?.length ?? 0) > 0 ? (
          <View style={{ marginBottom: 6 }}>
            {quote.experiences.length > 0 ? (
              <Text style={styles.h1}>Experiencias</Text>
            ) : null}
            {quote.experiences.map((experience) => (
              <View
                key={experience.id}
                style={{ marginBottom: 12, padding: 10, border: "1pt solid #e5e7eb", borderRadius: 4 }}
                wrap={false}
              >
                <Text style={styles.h3}>{experience.name}</Text>
                {experience.duration ? (
                  <Text style={styles.small}>{experience.duration}</Text>
                ) : null}
                <Text style={{ ...styles.small, marginTop: 4 }}>Incluida en el total</Text>
              </View>
            ))}
            {(quote.places ?? []).map((group) => (
              <View key={group.title}>
                <Text style={styles.h2}>{group.title}</Text>
                <Text style={{ ...styles.small, marginBottom: 6 }}>
                  Recomendaciones no incluidas en el precio
                </Text>
                {group.items.map((place) => (
                  <View key={place.name} style={{ marginBottom: 6 }} wrap={false}>
                    <Text style={styles.h3}>{place.name}</Text>
                    <Text style={styles.small}>{place.detail}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        <View wrap={false} style={{ marginTop: 10 }}>
          <Text style={styles.h1}>Resumen económico</Text>
          <SummaryBlockPdf quote={quote} variant={variant} styles={styles} branding={branding} />
        </View>

        {hasAccessibilityInfo(quote) ? (
          <PDFAccessibilityBlock quote={quote} />
        ) : null}

        {variant === "agent" && quote.recommendations ? (
          <RecommendationsBlock
            recommendations={quote.recommendations}
            variant="agent"
          />
        ) : null}

        <PDFFooter branding={branding} styles={styles} pageLabel="Propuesta" />
      </Page>
    </Document>
  );
}

function FlightBlockPdf({
  flight,
  variant,
  styles,
  branding,
}: {
  flight: PremiumPdfFlight;
  variant: "agent" | "client";
  styles: ReturnType<typeof createStyles>;
  branding: AgencyBranding;
}) {
  const route = `${flight.origin ?? "?"} - ${flight.destination ?? "?"}`;
  const airline = flight.carrierName ?? flight.carrier ?? "—";
  const depTime = flight.departureTime ?? "—";
  const arrTime = flight.arrivalTime ?? "—";
  const duration = flight.duration ?? "—";
  const stops = formatStopsLabel(flight.stops);
  const cabinFareBag = [flight.cabinClass, flight.fareName, flight.baggageIncluded]
    .filter(Boolean)
    .join(" · ");

  return (
    <View
      style={{
        marginBottom: 12,
        padding: 10,
        border: "1pt solid #e5e7eb",
        borderRadius: 4,
      }}
      wrap={false}
    >
      <Text style={styles.h3}>
        {airline} · {route}
      </Text>
      <Text style={styles.small}>
        {flight.departureDate ? `${flight.returnLeg ? "Ida: " : ""}${formatPdfDate(flight.departureDate)} · ` : ""}
        {depTime} - {arrTime} · {duration} · {stops}
      </Text>
      {flight.returnLeg ? (
        <Text style={styles.small}>
          Vuelta: {formatPdfDate(flight.returnLeg.departureDate)} · {flight.returnLeg.departureTime} -{" "}
          {flight.returnLeg.arrivalTime} · {flight.returnLeg.duration} ·{" "}
          {formatStopsLabel(flight.returnLeg.stops)}
        </Text>
      ) : null}
      {cabinFareBag ? (
        <Text style={styles.small}>{cabinFareBag}</Text>
      ) : null}
      <View style={{ marginTop: 6, alignSelf: "flex-end" }}>
        {variant === "agent" ? (
          <>
            <Text style={styles.small}>
              Neto: {Math.round(flight.price)} {flight.currency}
            </Text>
            <Text style={{ ...styles.h3, color: branding.primaryColor }}>
              PVP incluido en total
            </Text>
          </>
        ) : (
          <Text style={{ ...styles.h3, color: branding.primaryColor }}>
            Incluido
          </Text>
        )}
      </View>
    </View>
  );
}

function SummaryBlockPdf({
  quote,
  variant,
  styles,
  branding,
}: {
  quote: PremiumPdfQuote;
  variant: "agent" | "client";
  styles: ReturnType<typeof createStyles>;
  branding: AgencyBranding;
}) {
  const { pricing } = quote;
  const currency = pricing.currency;

  return (
    <View style={{ marginTop: 8 }}>
      {variant === "agent" ? (
        <>
          <SummaryRow
            label="Coste neto"
            value={`${Math.round(pricing.baseTotal)} ${currency}`}
            styles={styles}
          />
          <SummaryRow
            label="Margen"
            value={`${Math.round(pricing.margin)} ${currency}`}
            styles={styles}
          />
        </>
      ) : null}
      <View
        style={{
          marginTop: 8,
          padding: 12,
          backgroundColor: "#f8fafc",
          borderRadius: 4,
        }}
      >
        <Text style={styles.small}>Total propuesta</Text>
        <Text style={{ ...styles.h2, color: branding.primaryColor }}>
          {Math.round(pricing.finalTotal)} {currency}
        </Text>
        {quote.live ? (
          <Text style={{ ...styles.small, marginTop: 4 }}>
            Precio sujeto a disponibilidad en el momento de la reserva
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function SummaryRow({
  label,
  value,
  styles,
}: {
  label: string;
  value: string;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        marginBottom: 4,
      }}
    >
      <Text style={styles.small}>{label}</Text>
      <Text style={styles.paragraph}>{value}</Text>
    </View>
  );
}

function createStyles(branding: AgencyBranding) {
  return StyleSheet.create({
    coverPage: {
      backgroundColor: branding.primaryColor,
      color: "#ffffff",
      padding: 0,
    },
    page: {
      padding: 32,
      paddingBottom: 48,
      fontSize: 10,
      fontFamily: branding.fontFamily,
      color: branding.textColor,
    },
    h1: {
      fontSize: 18,
      fontWeight: "bold",
      marginBottom: 12,
      color: branding.primaryColor,
      borderBottom: `2pt solid ${branding.primaryColor}`,
      paddingBottom: 4,
    },
    h2: {
      fontSize: 13,
      fontWeight: "bold",
      marginTop: 12,
      marginBottom: 6,
      color: branding.primaryColor,
    },
    h3: {
      fontSize: 11,
      fontWeight: "bold",
      marginBottom: 4,
    },
    paragraph: {
      fontSize: 10,
      lineHeight: 1.5,
      marginBottom: 6,
    },
    small: {
      fontSize: 9,
      color: "#4b5563",
    },
    accent: { color: branding.accentColor },
    primary: { color: branding.primaryColor },
    secondary: { color: branding.secondaryColor },
  });
}
