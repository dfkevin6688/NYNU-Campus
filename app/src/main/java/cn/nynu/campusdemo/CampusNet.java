package cn.nynu.campusdemo;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;

import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;

/**
 * 判断手机当前出口是不是「真的在校园网里」。
 *
 * 只看校内域名通不通不够：TUN 代理 / EasyConnect 会把校内域名一并透传，
 * 那种情况下仍然是 VPN。因此规则是：
 *   1. 默认网络带 VPN 传输（或缺少 NOT_VPN 能力）→ 一律不算校园网；
 *   2. 非 VPN 时，DNS 或本机地址落在校园网段（211.84.0.0/16）→ 算校园网。
 */
final class CampusNet {
    private static final String CAMPUS_PREFIX = "211.84.";

    private CampusNet() { }

    static final class State {
        boolean vpn;
        boolean campusDns;
        boolean campusAddress;
        boolean campus;
        String detail = "";

        @Override public String toString() { return detail; }
    }

    static State inspect(Context context) {
        State state = new State();
        try {
            ConnectivityManager manager =
                    (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network active = manager == null ? null : manager.getActiveNetwork();
            if (active == null) {
                state.detail = "no-network";
                return state;
            }
            NetworkCapabilities caps = manager.getNetworkCapabilities(active);
            LinkProperties links = manager.getLinkProperties(active);
            if (caps != null) {
                state.vpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                        || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN);
            }
            List<String> dns = new ArrayList<>();
            if (links != null) {
                for (InetAddress address : links.getDnsServers()) {
                    if (address == null) continue;
                    String host = address.getHostAddress();
                    if (host == null) continue;
                    dns.add(host);
                    if (host.startsWith(CAMPUS_PREFIX)) state.campusDns = true;
                }
                for (LinkAddress address : links.getLinkAddresses()) {
                    String host = address.getAddress().getHostAddress();
                    if (host != null && host.startsWith(CAMPUS_PREFIX)) state.campusAddress = true;
                }
            }
            // VPN 下的 DNS 往往是 10.x / 127.0.0.1，即便能解析校内域名也不算校园网。
            state.campus = !state.vpn && (state.campusDns || state.campusAddress);
            state.detail = "vpn=" + state.vpn + " campusDns=" + state.campusDns
                    + " campusAddr=" + state.campusAddress + " dns=" + dns;
        } catch (Exception error) {
            state.detail = "inspect-failed:" + error.getMessage();
        }
        return state;
    }
}
