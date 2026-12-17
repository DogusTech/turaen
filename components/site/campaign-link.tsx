"use client"

import { useEffect, useState, type ComponentProps } from "react"
import { usePathname } from "next/navigation"
import { campaignHref, currentCampaign } from "@/lib/channel-attribution"

export function CampaignLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const [destination, setDestination] = useState(href)
  const path = usePathname()
  useEffect(() => { setDestination(campaignHref(href, currentCampaign())) }, [href, path])
  return <a {...props} href={destination} />
}
