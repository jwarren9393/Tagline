import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';

class CopyButton extends StatefulWidget {
  const CopyButton({
    super.key,
    required this.label,
    required this.text,
  });

  final String label;
  final String text;

  @override
  State<CopyButton> createState() => _CopyButtonState();
}

class _CopyButtonState extends State<CopyButton> {
  bool _copied = false;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _copy() async {
    await Clipboard.setData(ClipboardData(text: widget.text));
    if (!mounted) return;
    setState(() => _copied = true);
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 1400), () {
      if (mounted) setState(() => _copied = false);
    });
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('${widget.label} copied')),
    );
  }

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: widget.text.trim().isEmpty ? null : _copy,
      icon: Icon(
        _copied ? Icons.check_rounded : Icons.copy_rounded,
        size: 18,
      ),
      label: Text(_copied ? 'Copied' : widget.label),
      style: OutlinedButton.styleFrom(
        foregroundColor: _copied ? AppColors.amber : AppColors.mint,
        side: BorderSide(
          color: _copied
              ? AppColors.amber.withValues(alpha: 0.6)
              : AppColors.line,
        ),
      ),
    );
  }
}
